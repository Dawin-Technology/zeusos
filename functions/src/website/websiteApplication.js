/**
 * Job applications from the public website. `websiteApplication` stores the CV in
 * a private Storage path no client can reach and the application in
 * `job_applications`, which only the parent org can read. `getJobApplicationCvUrl`
 * is the only way to a CV: one short-lived link at a time. `scheduledJobApplicationRetention`
 * deletes both when the period the applicant agreed to ends. Decisions live in
 * lib/websiteApplicationPlan.js. Ported from DawinOS website/websiteApplication.js;
 * the inbox email is an in-app notice here.
 */

'use strict';

const admin = require('firebase-admin');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { logger } = require('firebase-functions');
const { ALLOWED_ORIGINS } = require('../config/cors');
const { assertStaffCaller } = require('../auth/staffGate');
const { assertParentOrgPrincipal } = require('../assignment/lib/auth');
const { notifyAudience } = require('../lib/noticeDelivery');
const forms = require('./lib/websiteFormPlan');
const plan = require('./lib/websiteApplicationPlan');
const { applicationLink } = require('../hr-central/lib/jobPositionPlan');
const { RATE_COLLECTION, acceptPost, readForm, withinRateLimit } = require('./websiteFormRequest');

if (!admin.apps.length) admin.initializeApp();

const REGION = 'europe-west1';
const COLLECTION = 'job_applications';
const POSITIONS = 'job_positions';

exports.websiteApplication = onRequest(
  { region: REGION, cors: [...forms.WEBSITE_ORIGINS], memory: '512MiB', maxInstances: 5 },
  async (req, res) => {
    if (!acceptPost(req, res)) return;
    if ((req.rawBody?.length || 0) > plan.MAX_POST_BYTES) {
      res.status(413).json({ error: 'the CV is over 5 MB' });
      return;
    }
    let form;
    try {
      form = await readForm(req);
    } catch {
      res.status(400).json({ error: 'not a form' });
      return;
    }
    const parsed = plan.parseApplication(form.fields);
    if (parsed.ignored) {
      res.status(200).json({ status: 'received', reference: null });
      return;
    }
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const bytes = form.files.cv ? Buffer.from(await form.files.cv.arrayBuffer()) : null;
    const cv = plan.checkCv(bytes);
    if (cv.error) {
      res.status(400).json({ error: cv.error });
      return;
    }
    if (!(await withinRateLimit(req, 'application'))) {
      res.status(429).json({ error: 'too many applications' });
      return;
    }

    const db = admin.firestore();
    const now = new Date();
    const settings = (await db.doc(forms.SETTINGS_PATH).get().catch(() => null))?.data() || {};
    const months = plan.retentionMonths(settings);
    const ref = db.collection(COLLECTION).doc();
    const cvPath = `job-applications/${ref.id}/cv.${cv.kind.ext}`;
    const file = admin.storage().bucket().file(cvPath);

    let reference;
    try {
      await file.save(bytes, { resumable: false, contentType: cv.kind.contentType });
      // The number and the application commit together, so no number is issued for nothing.
      reference = await db.runTransaction(async (tx) => {
        const counterRef = db.collection('careers_counters').doc(plan.COUNTER_ID);
        const number = ((await tx.get(counterRef)).data()?.value || 0) + 1;
        const postedId = forms.clean(form.fields.positionId, 128);
        const positionRef = /^[A-Za-z0-9_-]+$/.test(postedId) ? db.collection(POSITIONS).doc(postedId) : null;
        const positionSnap = positionRef ? await tx.get(positionRef) : null;
        const link = applicationLink(postedId, positionSnap?.data());
        const issued = plan.referenceFor(number);
        tx.set(counterRef, { value: number }, { merge: true });
        if (link.positionId) tx.update(positionRef, { applicationCount: admin.firestore.FieldValue.increment(1) });
        tx.create(ref, {
          ...parsed.application,
          ...link,
          reference: issued,
          cvPath,
          cvContentType: cv.kind.contentType,
          cvBytes: bytes.length,
          consentAtMs: now.getTime(),
          retentionMonths: months,
          deleteAfterMs: plan.deleteAfterMs(now.getTime(), months),
          createdAt: now,
        });
        return issued;
      });
    } catch (err) {
      logger.error('[websiteApplication] could not store the application', { id: ref.id, error: err.message });
      await file.delete({ ignoreNotFound: true }).catch(() => undefined);
      res.status(500).json({ error: 'not received' });
      return;
    }

    // The application is safe by now; a failed notice must not make the applicant send it again.
    await Promise.resolve(notifyAudience(db, {
      audience: { kind: 'parent_org' },
      ...plan.applicationNotice(parsed.application, { reference }),
      dedupeKey: `website_application_${ref.id}`,
    })).catch((err) => logger.error('[websiteApplication] could not send the notice', { id: ref.id, error: err.message }));

    logger.info('[websiteApplication] received', { id: ref.id, reference });
    res.status(201).json({ status: 'received', reference });
  },
);

exports.getJobApplicationCvUrl = onCall({ region: REGION, cors: ALLOWED_ORIGINS, memory: '256MiB' }, async (request) => {
  await assertStaffCaller(request.auth, 'read a job application');
  await assertParentOrgPrincipal(request.auth);
  const id = String(request.data?.applicationId || '');
  if (!id || id.includes('/')) throw new HttpsError('invalid-argument', 'applicationId is required.');
  const snap = await admin.firestore().collection(COLLECTION).doc(id).get();
  if (!snap.exists) throw new HttpsError('not-found', 'That application has gone.');
  const { cvPath, reference } = snap.data();
  const ext = cvPath.split('.').pop();
  const [url] = await admin.storage().bucket().file(cvPath).getSignedUrl({
    action: 'read',
    expires: Date.now() + plan.CV_LINK_TTL_MS,
    responseDisposition: `attachment; filename="${reference}-cv.${ext}"`,
  });
  logger.info('[websiteApplication] CV opened', { id, by: request.auth.uid });
  return { url };
});

exports.scheduledJobApplicationRetention = onSchedule(
  { schedule: '30 1 * * *', timeZone: 'Africa/Kampala', region: REGION, memory: '256MiB' },
  async () => {
    const db = admin.firestore();
    const nowMs = Date.now();
    const due = await db.collection(COLLECTION).where('deleteAfterMs', '<=', nowMs).limit(200).get();
    let deleted = 0;
    for (const doc of due.docs) {
      try {
        // The CV first: a failure here leaves the row, so tomorrow's run tries again.
        await admin.storage().bucket().file(doc.data().cvPath).delete({ ignoreNotFound: true });
        await doc.ref.delete();
        deleted += 1;
        const { positionId } = doc.data();
        if (positionId) {
          await db.collection(POSITIONS).doc(positionId).update({ applicationCount: admin.firestore.FieldValue.increment(-1) }).catch(() => undefined);
        }
      } catch (err) {
        logger.error('[websiteApplication] could not delete an expired application', { id: doc.id, error: err.message });
      }
    }
    const stale = await db.collection(RATE_COLLECTION).where('expiresAtMs', '<=', nowMs).limit(400).get();
    const batch = db.batch();
    stale.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    logger.info('[websiteApplication] retention', { deleted, due: due.size, rateRecords: stale.size });
  },
);
