/**
 * Rebuilds the public website: after approved content changes, each night so an
 * expired job drops off, and on request. The build itself is the Cloud Build
 * trigger on the Zeus Group website repo (its cloudbuild.yaml); this starts it
 * and records how it ended on `website_publish/status`. Decisions live in
 * lib/websitePublishPlan.js. Nothing starts until an admin turns publishing on
 * (`systemSettings/websiteLaunch`); the site's own live build checks the same switch.
 * A build that cannot start is recorded as `NOT_STARTED`.
 * Ported from DawinOS website/websitePublish.js.
 *
 * Setup, once: scripts/website-publish/setup.sh.
 */

'use strict';

const admin = require('firebase-admin');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onMessagePublished } = require('firebase-functions/v2/pubsub');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { logger } = require('firebase-functions');
const { GoogleAuth } = require('google-auth-library');
const { ALLOWED_ORIGINS } = require('../config/cors');
const { websiteEditor } = require('./websiteAccess');
const plan = require('./lib/websitePublishPlan');

if (!admin.apps.length) admin.initializeApp();

const REGION = 'europe-west1';
const CALL_OPTIONS = { region: REGION, cors: ALLOWED_ORIGINS, memory: '256MiB' };
const statusRef = () => admin.firestore().collection('website_publish').doc('status');
const launchRef = () => admin.firestore().collection('systemSettings').doc('websiteLaunch');
const previewRef = () => admin.firestore().collection('website_publish').doc('preview');
const HOSTING_SITE = 'zeusgroup-web';

let auth = null;
async function accessToken() {
  if (!auth) auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  return auth.getAccessToken();
}

async function runTrigger(triggerName = plan.TRIGGER_NAME, substitutions = undefined) {
  const project = process.env.GCLOUD_PROJECT;
  const url = `https://cloudbuild.googleapis.com/v1/projects/${project}/locations/${REGION}/triggers/${triggerName}:run`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: { branchName: 'main', ...(substitutions ? { substitutions } : {}) } }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error?.message || `Cloud Build answered ${res.status}`);
  return body.metadata?.build?.id || null;
}

/** Marks the request in a transaction, so two approvals at once start one build. */
async function requestPublish(reason) {
  const ref = statusRef();
  const decision = await admin.firestore().runTransaction(async (tx) => {
    const [snap, launch] = await tx.getAll(ref, launchRef());
    const out = plan.planRequest({ status: snap.data(), reason, nowMs: Date.now(), on: plan.publishingIsOn(launch.data()) });
    if (out.patch) tx.set(ref, out.patch, { merge: true });
    return out;
  });
  if (decision.held) {
    logger.info('[websitePublish] not started: publishing is off', { reason });
    return { started: false, held: true };
  }
  if (!decision.start) return { started: false };
  try {
    const buildId = await runTrigger();
    // A finish that already arrived closed the status; do not reopen it by writing an id.
    await admin.firestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.data()?.state === 'running' && !snap.data()?.buildId) tx.update(ref, { buildId });
    });
    logger.info('[websitePublish] started', { buildId, reason });
    return { started: true, buildId };
  } catch (err) {
    logger.error('[websitePublish] could not start the build', { error: err.message, reason });
    await ref.set(plan.planStartFailed({ message: err.message, nowMs: Date.now() }), { merge: true });
    return { started: false, error: err.message };
  }
}

exports.onWebsiteContentPublishedChange = onDocumentWritten(
  { document: 'website_content/{contentId}', region: REGION, memory: '256MiB' },
  async (event) => {
    if (!plan.publishedChanged(event.data?.before?.data(), event.data?.after?.data())) return;
    await requestPublish(`content ${event.params.contentId}`);
  },
);

/** The channel's address is Hosting's to choose, so it is asked for rather than assumed. */
async function previewChannelUrl() {
  const res = await fetch(`https://firebasehosting.googleapis.com/v1beta1/sites/${HOSTING_SITE}/channels/${plan.PREVIEW_CHANNEL}`, {
    headers: { Authorization: `Bearer ${await accessToken()}` },
  });
  if (!res.ok) throw new Error(`Hosting answered ${res.status}`);
  return (await res.json()).url || null;
}

async function recordPreviewFinish(build) {
  const ref = previewRef();
  const decision = plan.planBuildEvent({ status: (await ref.get()).data(), build, nowMs: Date.now() });
  if (!decision) return;
  const url = build.status === 'SUCCESS' ? await previewChannelUrl().catch((err) => {
    logger.error('[websitePublish] could not read the preview address', { error: err.message });
    return null;
  }) : null;
  await ref.set({ ...decision.patch, url }, { merge: true });
}

exports.onWebsiteBuildEvent = onMessagePublished({ topic: 'cloud-builds', region: REGION, memory: '256MiB' }, async (event) => {
  const build = event.data.message.json;
  if (plan.isPreviewBuild(build)) {
    await recordPreviewFinish(build);
    return;
  }
  if (!plan.isPublishBuild(build)) return;
  const ref = statusRef();
  const decision = await admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const out = plan.planBuildEvent({ status: snap.data(), build, nowMs: Date.now() });
    if (out) tx.set(ref, out.patch, { merge: true });
    return out;
  });
  if (decision) logger.info('[websitePublish] finished', { buildId: build.id, status: build.status });
  if (decision?.rebuild) await requestPublish(decision.rebuild);
});

// A closed job must leave the site on the day after its closing date, with no one approving anything.
exports.scheduledWebsiteRebuild = onSchedule(
  { schedule: '5 0 * * *', timeZone: 'Africa/Kampala', region: REGION, memory: '256MiB' },
  async () => {
    await requestPublish('nightly rebuild');
  },
);

exports.publishWebsiteNow = onCall(CALL_OPTIONS, async (request) => {
  await websiteEditor(request.auth, 'publish the website');
  const out = await requestPublish('requested in ZeusOS');
  if (out.error) throw new HttpsError('failed-precondition', out.error);
  return { started: out.started, held: out.held === true };
});

exports.previewWebsiteDraft = onCall(CALL_OPTIONS, async (request) => {
  await websiteEditor(request.auth, 'preview website content');
  const contentId = String(request.data?.contentId || '');
  const versionId = String(request.data?.versionId || '');
  const ref = previewRef();
  const decision = await admin.firestore().runTransaction(async (tx) => {
    const out = plan.planPreviewRequest({ status: (await tx.get(ref)).data(), contentId, versionId, nowMs: Date.now() });
    if (out.refused) return out;
    const version = await tx.get(admin.firestore().doc(`website_content/${contentId}/versions/${versionId}`));
    if (!version.exists) return { refused: 'That version no longer exists.' };
    tx.set(ref, out.patch, { merge: true });
    return out;
  });
  if (decision.refused) throw new HttpsError('failed-precondition', decision.refused);
  try {
    const buildId = await runTrigger(plan.PREVIEW_TRIGGER_NAME, { _CONTENT_ID: contentId, _VERSION_ID: versionId });
    await admin.firestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.data()?.state === 'running' && !snap.data()?.buildId) tx.update(ref, { buildId });
    });
    return { started: true };
  } catch (err) {
    logger.error('[websitePublish] could not start a preview', { error: err.message });
    await ref.set(plan.planStartFailed({ message: err.message, nowMs: Date.now() }), { merge: true });
    throw new HttpsError('failed-precondition', 'The preview could not be started.');
  }
});
