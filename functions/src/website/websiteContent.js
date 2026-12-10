/**
 * `saveWebsiteDraft`, `discardWebsiteDraft`, `submitWebsiteContent`, `decideWebsiteContent`,
 * `unpublishWebsiteContent` — the only writers of website content. Decisions live in
 * lib/websiteContentPlan.js; this is auth, reads and writes. Ported from DawinOS
 * website/websiteContent.js.
 *
 * firestore.rules give every client read-only access, admin included, so nothing
 * reaches the public site except through an approval here.
 */

'use strict';

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { logger } = require('firebase-functions');
const { ALLOWED_ORIGINS } = require('../config/cors');
const { websiteCaller, websiteEditor } = require('./websiteAccess');
const plan = require('./lib/websiteContentPlan');
const { SETTINGS_PATH: WEBSITE_FORMS_SETTINGS } = require('./lib/websiteFormPlan');

if (!admin.apps.length) admin.initializeApp();

const COLLECTION = 'website_content';
const OPTIONS = { region: 'europe-west1', cors: ALLOWED_ORIGINS, memory: '256MiB' };
const REFUSAL_CODES = {
  not_found: 'not-found',
  self_approval: 'permission-denied',
  not_allowed: 'permission-denied',
  invalid: 'invalid-argument',
  wrong_state: 'failed-precondition',
};

const actorOf = (request, action) => websiteEditor(request.auth, action);

function idOf(data, field) {
  const id = String((data && data[field]) || '');
  if (!id || id.includes('/')) throw new HttpsError('invalid-argument', `${field} is required.`);
  return id;
}

function asHttps(err) {
  if (err instanceof plan.WebsiteContentRefusal) {
    return new HttpsError(REFUSAL_CODES[err.code] || 'failed-precondition', err.message, { reason: err.code });
  }
  return err;
}

function refs(contentId, versionId) {
  const head = admin.firestore().collection(COLLECTION).doc(contentId);
  return { head, version: versionId ? head.collection('versions').doc(versionId) : null };
}

/** The items a template links to, read inside the transaction so a decision acts on what is stored now. */
async function readRefHeads(tx, head, version) {
  if (!head || head.type !== 'template' || !version) return {};
  const ids = [...new Set(plan.templateRefs(version.data || {}).map((r) => r.id))].filter((id) => !id.includes('/'));
  if (!ids.length) return {};
  const collection = admin.firestore().collection(COLLECTION);
  const snaps = await tx.getAll(...ids.map((id) => collection.doc(id)));
  return Object.fromEntries(snaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
}

/** Reads the head and version together, so a decision acts on what is stored now. */
async function readBoth(tx, ref) {
  const [head, version] = await Promise.all([tx.get(ref.head), ref.version ? tx.get(ref.version) : null]);
  return { head: head.exists ? head.data() : null, version: version && version.exists ? version.data() : null };
}

exports.saveWebsiteDraft = onCall(OPTIONS, async (request) => {
  const actor = await actorOf(request, 'save website content');
  const input = request.data || {};
  const collection = admin.firestore().collection(COLLECTION);
  let contentId;
  try {
    contentId = input.contentId ? idOf(input, 'contentId')
      : input.type === 'template' ? plan.templateContentId(input.data && input.data.pageKey)
        : collection.doc().id;
  } catch (err) {
    throw asHttps(err);
  }
  const isNewVersion = !input.versionId;
  const ref = refs(contentId, null);
  const versionId = isNewVersion ? ref.head.collection('versions').doc().id : idOf(input, 'versionId');
  ref.version = ref.head.collection('versions').doc(versionId);
  try {
    await admin.firestore().runTransaction(async (tx) => {
      const { head, version } = await readBoth(tx, ref);
      const out = plan.planSaveDraft({ head, version, input, contentId, versionId, isNewVersion, actor, at: admin.firestore.Timestamp.now() });
      tx.set(ref.head, out.headWrite, { merge: true });
      tx.set(ref.version, out.versionWrite, { merge: true });
    });
  } catch (err) {
    throw asHttps(err);
  }
  return { contentId, versionId, status: 'draft' };
});

exports.discardWebsiteDraft = onCall(OPTIONS, async (request) => {
  const actor = await actorOf(request, 'discard website content');
  const contentId = idOf(request.data, 'contentId');
  const versionId = idOf(request.data, 'versionId');
  const ref = refs(contentId, versionId);
  try {
    await admin.firestore().runTransaction(async (tx) => {
      const { head, version } = await readBoth(tx, ref);
      plan.planDiscardDraft({ head, version, actor });
      tx.delete(ref.version);
      // An item whose only draft this was, never published, has nothing left to keep.
      const others = await tx.get(ref.head.collection('versions').limit(2));
      if (!head.latestVersion && others.docs.every((d) => d.id === versionId)) tx.delete(ref.head);
    });
  } catch (err) {
    throw asHttps(err);
  }
  return { contentId, versionId, status: 'discarded' };
});

exports.submitWebsiteContent = onCall(OPTIONS, async (request) => {
  const actor = await actorOf(request, 'submit website content');
  const contentId = idOf(request.data, 'contentId');
  const versionId = idOf(request.data, 'versionId');
  const ref = refs(contentId, versionId);
  try {
    await admin.firestore().runTransaction(async (tx) => {
      const { head, version } = await readBoth(tx, ref);
      const refHeads = await readRefHeads(tx, head, version);
      const out = plan.planSubmit({ head, version, versionId, actor, at: admin.firestore.Timestamp.now(), refHeads });
      tx.update(ref.version, out.versionPatch);
      tx.update(ref.head, out.headPatch);
    });
  } catch (err) {
    throw asHttps(err);
  }
  return { contentId, versionId, status: 'submitted' };
});

exports.decideWebsiteContent = onCall(OPTIONS, async (request) => {
  const { actor, isEditor: hasGrant } = await websiteCaller(request.auth, 'decide website content');
  const settings = await admin.firestore().doc(WEBSITE_FORMS_SETTINGS).get();
  const advertApproverUid = (settings.exists && settings.data().advertApproverUid) || null;
  if (!hasGrant && actor.uid !== advertApproverUid) {
    throw new HttpsError('permission-denied', 'Only Zeus Group staff can decide website content.');
  }
  const contentId = idOf(request.data, 'contentId');
  const versionId = idOf(request.data, 'versionId');
  const decision = String((request.data && request.data.decision) || '');
  if (decision !== 'approve' && decision !== 'reject') {
    throw new HttpsError('invalid-argument', 'decision must be approve or reject.');
  }
  const ref = refs(contentId, versionId);
  try {
    const status = await admin.firestore().runTransaction(async (tx) => {
      const { head, version } = await readBoth(tx, ref);
      const at = admin.firestore.Timestamp.now();
      // Outside the parent org, the named approver decides only what the exception covers.
      if (!hasGrant && head && !plan.isCeoException(head, actor, advertApproverUid)) {
        throw new HttpsError('permission-denied', 'Only Zeus Group staff can decide website content.');
      }
      const out = decision === 'approve'
        ? plan.planApprove({ head, version, versionId, actor, at, refHeads: await readRefHeads(tx, head, version), advertApproverUid })
        : plan.planReject({ head, version, versionId, actor, at, reason: request.data.reason });
      tx.update(ref.version, out.versionPatch);
      tx.update(ref.head, out.headPatch);
      if (out.supersededVersionId) {
        tx.update(ref.head.collection('versions').doc(out.supersededVersionId), { status: 'superseded', supersededBy: versionId, supersededAt: at });
      }
      return out.versionPatch.status;
    });
    logger.info('[websiteContent] decided', { contentId, versionId, status, by: actor.uid });
    return { contentId, versionId, status };
  } catch (err) {
    throw asHttps(err);
  }
});

exports.unpublishWebsiteContent = onCall(OPTIONS, async (request) => {
  const actor = await actorOf(request, 'unpublish website content');
  const contentId = idOf(request.data, 'contentId');
  const ref = refs(contentId);
  try {
    await admin.firestore().runTransaction(async (tx) => {
      const { head } = await readBoth(tx, ref);
      const out = plan.planUnpublish({ head, actor, at: admin.firestore.Timestamp.now(), reason: request.data.reason });
      tx.update(ref.head.collection('versions').doc(out.withdrawnVersionId), out.versionPatch);
      tx.update(ref.head, out.headPatch);
    });
    logger.info('[websiteContent] unpublished', { contentId, by: actor.uid });
    return { contentId, status: 'unpublished' };
  } catch (err) {
    throw asHttps(err);
  }
});
