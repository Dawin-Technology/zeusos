/**
 * Job positions in HR. The callables are the only writers; rules give every client
 * read-only access. `onJobPositionAdvertSync` keeps the careers advert in step and
 * `onJobAdvertChanged` tells HR's screens where it stands. Decisions live in
 * lib/jobPositionPlan.js. Ported from DawinOS hr/jobPositions.js.
 */

'use strict';

const admin = require('firebase-admin');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { logger } = require('firebase-functions');
const { ALLOWED_ORIGINS } = require('../config/cors');
const { assertStaffCaller } = require('../auth/staffGate');
const { assertParentOrgPrincipal } = require('../assignment/lib/auth');
const plan = require('./lib/jobPositionPlan');

if (!admin.apps.length) admin.initializeApp();

const REGION = 'europe-west1';
const OPTIONS = { region: REGION, cors: ALLOWED_ORIGINS, memory: '256MiB' };
const POSITIONS = 'job_positions';
const APPLICATIONS = 'job_applications';
const WEBSITE_CONTENT = 'website_content';
const REFUSALS = { not_found: 'not-found', invalid: 'invalid-argument', wrong_state: 'failed-precondition' };
// What the advert is made of. A change to a count or the advert's own state is not a reason to look again.
const ADVERT_FIELDS = ['title', 'companyId', 'place', 'employmentType', 'summary', 'closes', 'do', 'qualifications', 'bring', 'linkLabel', 'prompt', 'status', 'postOnWebsite'];

/** Hiring is run by the parent org, like role profiles (./role-profiles.js). */
async function hrActor(request, action) {
  await assertStaffCaller(request.auth, action);
  await assertParentOrgPrincipal(request.auth);
  return { uid: request.auth.uid };
}

function idOf(data, field) {
  const id = String((data && data[field]) || '');
  if (!id || id.includes('/')) throw new HttpsError('invalid-argument', `${field} is required.`);
  return id;
}

async function guarded(work) {
  try {
    return await work();
  } catch (err) {
    if (err instanceof plan.JobPositionRefusal) throw new HttpsError(REFUSALS[err.code] || 'failed-precondition', err.message, { reason: err.code });
    throw err;
  }
}

const now = () => admin.firestore.Timestamp.now();

exports.saveJobPosition = onCall(OPTIONS, async (request) => {
  const actor = await hrActor(request, 'save a job position');
  const db = admin.firestore();
  const input = request.data || {};
  const id = input.positionId ? idOf(input, 'positionId') : db.collection(POSITIONS).doc().id;
  const ref = db.collection(POSITIONS).doc(id);
  return guarded(() => db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (input.positionId && !snap.exists) throw new HttpsError('not-found', 'That position does not exist.');
    const out = plan.planSave({ existing: snap.data(), input, actor, at: now() });
    if (snap.exists) {
      tx.update(ref, out);
      return { positionId: id, number: snap.data().number };
    }
    // Sequences restart each year per company, and the number and the position commit together.
    const year = new Date().getUTCFullYear();
    const counterRef = db.collection('careers_counters').doc(`job_positions__${plan.COMPANY_CODES[out.companyId]}-${year}`);
    const sequence = ((await tx.get(counterRef)).data()?.value || 0) + 1;
    const number = plan.positionNumber(out.companyId, year, sequence);
    tx.set(counterRef, { value: sequence }, { merge: true });
    tx.create(ref, { ...out, number });
    return { positionId: id, number };
  }));
});

exports.setJobPositionStatus = onCall(OPTIONS, async (request) => {
  const actor = await hrActor(request, 'change a job position');
  const ref = admin.firestore().collection(POSITIONS).doc(idOf(request.data, 'positionId'));
  await guarded(() => admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    tx.update(ref, plan.planStatus({ existing: snap.data(), next: request.data.status, actor, at: now() }));
  }));
  return { status: request.data.status };
});

exports.setJobPositionPosted = onCall(OPTIONS, async (request) => {
  const actor = await hrActor(request, 'post a job position');
  const ref = admin.firestore().collection(POSITIONS).doc(idOf(request.data, 'positionId'));
  await guarded(() => admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    tx.update(ref, plan.planPost({ existing: snap.data(), post: request.data.post, actor, at: now() }));
  }));
  return { posted: Boolean(request.data.post) };
});

exports.linkJobApplication = onCall(OPTIONS, async (request) => {
  const actor = await hrActor(request, 'link a job application');
  const db = admin.firestore();
  const appRef = db.collection(APPLICATIONS).doc(idOf(request.data, 'applicationId'));
  const positionId = request.data.positionId ? idOf(request.data, 'positionId') : null;
  return guarded(() => db.runTransaction(async (tx) => {
    const app = await tx.get(appRef);
    const position = positionId ? await tx.get(db.collection(POSITIONS).doc(positionId)) : null;
    const previous = app.data()?.positionId ? db.collection(POSITIONS).doc(app.data().positionId) : null;
    const previousSnap = previous && previous.id !== positionId ? await tx.get(previous) : null;
    const out = plan.planRelink({ application: app.data(), positionId, position: position?.data(), actor, at: now() });
    if (out.unchanged) return { changed: false };
    tx.update(appRef, out.patch);
    const { increment } = admin.firestore.FieldValue;
    if (previousSnap?.exists) tx.update(previous, { applicationCount: increment(-1) });
    if (position) tx.update(position.ref, { applicationCount: increment(1) });
    return { changed: true };
  }));
});

exports.onJobPositionAdvertSync = onDocumentWritten(
  { document: `${POSITIONS}/{id}`, region: REGION, memory: '256MiB' },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (before && after && ADVERT_FIELDS.every((k) => JSON.stringify(before[k]) === JSON.stringify(after[k]))) return;

    const positionId = event.params.id;
    const db = admin.firestore();
    const headRef = db.collection(WEBSITE_CONTENT).doc(plan.advertIdFor(positionId));
    const versions = headRef.collection('versions');
    const out = await db.runTransaction(async (tx) => {
      const headSnap = await tx.get(headRef);
      const openSnap = await tx.get(versions.where('status', 'in', ['draft', 'submitted']));
      const head = headSnap.exists ? headSnap.data() : null;
      const decision = plan.planAdvertSync({ position: after, positionId, head, open: openSnap.docs.map((d) => ({ id: d.id, ...d.data() })) });
      const at = now();
      const close = (reason) => {
        for (const id of decision.closeVersionIds) tx.update(versions.doc(id), { status: 'rejected', decidedBy: plan.AUTHOR, decidedByName: 'HR', decidedAt: at, decisionReason: reason });
      };
      if (decision.action === 'remove') {
        close(`Removed: ${decision.reason}`);
        const patch = { pendingVersionId: null, updatedBy: plan.AUTHOR, updatedAt: at };
        if (head.published) {
          const { versionId, versionNumber } = head.published;
          tx.update(versions.doc(versionId), { status: 'withdrawn', withdrawnBy: plan.AUTHOR, withdrawnByName: 'HR', withdrawnAt: at, withdrawnReason: decision.reason });
          Object.assign(patch, { status: 'unpublished', published: null, unpublished: { versionId, versionNumber, by: plan.AUTHOR, byName: 'HR', at, reason: decision.reason } });
        }
        tx.update(headRef, patch);
      } else if (decision.action === 'submit') {
        close('Replaced by newer wording from HR');
        const versionRef = versions.doc();
        // Whoever saved the position shaped this advert, so they cannot approve it.
        tx.set(versionRef, {
          status: 'submitted',
          ...decision.content,
          note: 'From the job position in HR.',
          basedOnVersionId: head?.published?.versionId ?? null,
          createdBy: plan.AUTHOR,
          createdAt: at,
          updatedBy: plan.AUTHOR,
          updatedAt: at,
          editorUids: [plan.AUTHOR, after.updatedBy, after.createdBy].filter(Boolean),
          submittedBy: plan.AUTHOR,
          submittedByName: 'HR',
          submittedAt: at,
        });
        tx.set(headRef, {
          type: 'role',
          companyId: decision.companyId,
          title: decision.content.title,
          source: { positionId },
          pendingVersionId: versionRef.id,
          ...(head ? {} : { status: 'draft', createdBy: plan.AUTHOR, createdAt: at }),
          updatedBy: plan.AUTHOR,
          updatedAt: at,
        }, { merge: true });
      }
      return decision;
    });
    if (out.action !== 'none') logger.info('[jobPositions] advert', { positionId, action: out.action, reason: out.reason });
  },
);

// HR's screens read the position, so the advert's state is copied onto it.
exports.onJobAdvertChanged = onDocumentWritten(
  { document: `${WEBSITE_CONTENT}/{id}`, region: REGION, memory: '256MiB' },
  async (event) => {
    if (!event.params.id.startsWith('role--')) return;
    const ref = admin.firestore().collection(POSITIONS).doc(event.params.id.slice('role--'.length));
    const after = event.data?.after?.data();
    const before = event.data?.before?.data();
    const state = plan.advertStateOf(after);
    const pending = plan.pendingVersionOf(after);
    if (plan.advertStateOf(before) === state && plan.pendingVersionOf(before) === pending) return;
    await ref.update({ advertState: state, advertPendingVersionId: pending }).catch((err) => logger.warn('[jobPositions] advert state not recorded', { id: ref.id, error: err.message }));
  },
);

exports.scheduledJobPositionClosing = onSchedule(
  { schedule: '15 0 * * *', timeZone: 'Africa/Kampala', region: REGION, memory: '256MiB' },
  async () => {
    const db = admin.firestore();
    const open = await db.collection(POSITIONS).where('status', '==', 'open').get();
    const due = open.docs.filter((d) => plan.isPastClosing(d.data(), Date.now()));
    for (const doc of due) await doc.ref.update({ status: 'closed', updatedBy: plan.AUTHOR, updatedAt: now() });
    logger.info('[jobPositions] closing dates', { open: open.size, closed: due.length });
  },
);
