/**
 * `scheduledWebsiteEnquiryRetention`: every night, deletes website enquiries whose
 * period after the last contact has ended, with the lead, its history and the bell
 * notices made from each. One that ever became a deal is kept. Off until an admin chooses the period in Website → Settings
 * (`systemSettings/websiteForms.enquiryRetentionMonths`). Leads staff added by hand
 * are never touched. Decisions live in lib/websiteEnquiryRetentionPlan.js.
 */

'use strict';

const admin = require('firebase-admin');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { logger } = require('firebase-functions');
const { NOTICES_COLLECTION } = require('../lib/inAppNotice');
const forms = require('./lib/websiteFormPlan');
const plan = require('./lib/websiteEnquiryRetentionPlan');

if (!admin.apps.length) admin.initializeApp();

const PAGE = 200;

/**
 * One enquiry, decided and carried out in one transaction: a call logged or a deal moved on
 * while this runs is seen, and a failure leaves everything for tomorrow's run.
 */
async function retainEnquiry(db, enquiryRef, { months, now }) {
  return db.runTransaction(async (tx) => {
    const enquirySnap = await tx.get(enquiryRef);
    if (!enquirySnap.exists) return { action: 'keep', why: 'gone' };
    const enquiry = enquirySnap.data();
    // The id, not `enquiry.leadId`: a lead whose link was never written is still found.
    const leadId = forms.leadIdFor(enquiryRef.id);
    const leadRef = db.collection(forms.LEADS_COLLECTION).doc(leadId);
    const leadSnap = await tx.get(leadRef);
    const activities = await tx.get(leadRef.collection('activities'));
    const out = plan.planEnquiryRetention({
      enquiry,
      lead: leadSnap.exists ? leadSnap.data() : null,
      activities: activities.docs.map((d) => d.data()),
      months,
      nowMs: now.getTime(),
    });
    if (out.action === 'keep') return out;

    const notices = await tx.get(db.collection(NOTICES_COLLECTION).where('actionUrl', '==', `/crm/${leadId}`));
    [...activities.docs, ...notices.docs].forEach((d) => tx.delete(d.ref));
    tx.delete(leadRef);
    if (out.action === 'reduce') tx.set(enquiryRef, plan.planReducedEnquiry(enquiry, { now }));
    else tx.delete(enquiryRef);
    return out;
  });
}

async function runEnquiryRetention(db, { now = new Date(), pageSize = PAGE } = {}) {
  // A settings read that fails stops the run: never guess a period.
  const months = plan.enquiryRetentionMonths((await db.doc(forms.SETTINGS_PATH).get()).data());
  const counts = { months, checked: 0, deleted: 0, reduced: 0, kept: 0, undated: 0, failed: 0 };
  if (!months) return counts;

  // Kept enquiries stay in the results for good, so page past them rather than stop at one page.
  const due = db.collection(forms.ENQUIRIES_COLLECTION)
    .where('receivedAt', '<=', plan.receivedBefore(now.getTime(), months))
    .orderBy('receivedAt');
  let last = null;
  for (;;) {
    const page = await (last ? due.startAfter(last) : due).limit(pageSize).get();
    for (const doc of page.docs) {
      counts.checked += 1;
      try {
        const { action, why } = await retainEnquiry(db, doc.ref, { months, now });
        counts[{ delete: 'deleted', reduce: 'reduced', keep: 'kept' }[action]] += 1;
        if (why === 'no-date') {
          counts.undated += 1;
          logger.warn('[websiteEnquiryRetention] no readable date, so it was kept', { key: doc.id });
        }
      } catch (err) {
        counts.failed += 1;
        logger.error('[websiteEnquiryRetention] could not process an enquiry', { key: doc.id, error: err.message });
      }
    }
    if (page.size < pageSize) return counts;
    last = page.docs[page.docs.length - 1];
  }
}

exports.runEnquiryRetention = runEnquiryRetention;

exports.scheduledWebsiteEnquiryRetention = onSchedule(
  { schedule: '45 1 * * *', timeZone: 'Africa/Kampala', region: 'europe-west1', memory: '256MiB', timeoutSeconds: 540 },
  async () => {
    logger.info('[websiteEnquiryRetention] done', await runEnquiryRetention(admin.firestore()));
  },
);
