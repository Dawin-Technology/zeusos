/**
 * `websiteEnquiry`: the Zeus Group website's contact form. One enquiry is kept as
 * it arrived (`website_enquiries/{key}`), becomes a lead in the CRM, and tells
 * whoever should answer it. The stored enquiry is what counts as received, so a
 * CRM failure never loses one. Decisions live in lib/websiteFormPlan.js.
 *
 * Ported from DawinOS website/websiteEnquiry.js. DawinOS also emails an inbox;
 * ZeusOS has no outbound email yet, so the notice is in-app only.
 */

'use strict';

const admin = require('firebase-admin');
const { onRequest } = require('firebase-functions/v2/https');
const { logger } = require('firebase-functions');
const { notifyUser, notifyAudience } = require('../lib/noticeDelivery');
const plan = require('./lib/websiteFormPlan');
const { acceptPost, readForm, withinRateLimit } = require('./websiteFormRequest');

if (!admin.apps.length) admin.initializeApp();

const ALREADY_EXISTS = 6;

/** Creating by a key derived from the message is what makes a repeat one enquiry. */
async function storeEnquiry(db, enquiry, { key, now }) {
  try {
    await db.collection(plan.ENQUIRIES_COLLECTION).doc(key).create(plan.planEnquiryRecord(enquiry, { key, now }));
    return { duplicate: false };
  } catch (err) {
    if (err.code === ALREADY_EXISTS || /already exists/i.test(err.message || '')) return { duplicate: true };
    throw err;
  }
}

async function createLead(db, enquiry, { key, owner, now }) {
  const leadId = plan.leadIdFor(key);
  const ref = db.collection(plan.LEADS_COLLECTION).doc(leadId);
  const batch = db.batch();
  batch.set(ref, plan.planEnquiryLead(enquiry, { key, owner, now }));
  batch.set(ref.collection('activities').doc('enquiry'), plan.planEnquiryActivity(enquiry, { leadId, now }));
  batch.update(db.collection(plan.ENQUIRIES_COLLECTION).doc(key), { leadId });
  await batch.commit();
  return leadId;
}

/** The chosen package as published now. Not being able to look never loses the enquiry. */
async function withPackage(db, enquiry) {
  const chosen = enquiry.brief && enquiry.brief.package;
  if (!chosen) return enquiry;
  const head = await db.collection('website_content').doc(chosen.id).get().catch((err) => {
    logger.warn('[websiteEnquiry] could not read the package', { package: chosen.id, error: err.message });
    return null;
  });
  return { ...enquiry, brief: { ...enquiry.brief, package: plan.confirmPackage(chosen, head?.data()) } };
}

async function handleEnquiry(db, received, { now = new Date(), notify = { notifyUser, notifyAudience } } = {}) {
  const key = plan.enquiryKey(received, now.getTime());
  const enquiry = await withPackage(db, received);
  const stored = await storeEnquiry(db, enquiry, { key, now });
  if (stored.duplicate) return { key, duplicate: true };

  const settings = (await db.doc(plan.SETTINGS_PATH).get().catch(() => null))?.data() || {};
  const owner = settings.triageOwner && settings.triageOwner.uid ? settings.triageOwner : null;
  let leadId = null;
  try {
    leadId = await createLead(db, enquiry, { key, owner, now });
  } catch (err) {
    logger.error('[websiteEnquiry] could not create the lead', { key, error: err.message });
  }
  if (leadId) {
    const notice = { ...plan.enquiryNotice(enquiry, { leadId }), dedupeKey: `website_enquiry_${key}` };
    const told = owner
      ? notify.notifyUser(db, { userId: owner.uid, ...notice })
      : notify.notifyAudience(db, { audience: { kind: 'parent_org' }, ...notice });
    await Promise.resolve(told).catch((err) => logger.warn('[websiteEnquiry] could not notify', { key, error: err.message }));
  }
  return { key, duplicate: false, leadId };
}

exports.handleEnquiry = handleEnquiry;

exports.websiteEnquiry = onRequest(
  { region: 'europe-west1', cors: [...plan.WEBSITE_ORIGINS], memory: '256MiB', maxInstances: 5 },
  async (req, res) => {
    if (!acceptPost(req, res)) return;
    let parsed;
    try {
      parsed = plan.parseEnquiry((await readForm(req)).fields);
    } catch {
      res.status(400).json({ error: 'not a form' });
      return;
    }
    if (parsed.ignored) {
      res.status(200).json({ status: 'received' });
      return;
    }
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    if (!(await withinRateLimit(req, 'enquiry'))) {
      res.status(429).json({ error: 'too many messages' });
      return;
    }
    try {
      const out = await handleEnquiry(admin.firestore(), parsed.enquiry);
      logger.info('[websiteEnquiry] received', { key: out.key, company: parsed.enquiry.company, lead: Boolean(out.leadId), duplicate: out.duplicate });
      res.status(out.duplicate ? 200 : 201).json({ status: 'received' });
    } catch (err) {
      logger.error('[websiteEnquiry] not received', { error: err.message });
      res.status(500).json({ error: 'not received' });
    }
  },
);
