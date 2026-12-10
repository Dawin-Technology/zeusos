/**
 * employees/{id} write → the group website's `person` item. A change goes to approval; a person
 * no longer eligible comes off at once, and any open version of them is closed so it
 * cannot be approved afterwards. Decisions live in lib/websitePersonPlan.js.
 * Ported from DawinOS triggers/groupWebsitePersonSync.js.
 */

'use strict';

const admin = require('firebase-admin');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { logger } = require('firebase-functions');
const plan = require('./lib/websitePersonPlan');

if (!admin.apps.length) admin.initializeApp();

const websitePersonSync = onDocumentWritten(
  { document: 'employees/{id}', region: 'europe-west1', memory: '256MiB' },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before?.websiteProfile && !after?.websiteProfile) return;
    if (before && after && !plan.websiteRelevantChange(before, after)) return;

    const employeeId = event.params.id;
    const db = admin.firestore();
    const headRef = db.collection('website_content').doc(plan.personIdFor(employeeId));
    const versions = headRef.collection('versions');
    const outcome = await db.runTransaction(async (tx) => {
      const headSnap = await tx.get(headRef);
      const openSnap = await tx.get(versions.where('status', 'in', ['draft', 'submitted']));
      const open = openSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const head = headSnap.exists ? headSnap.data() : null;
      const out = plan.planPersonSync({ employee: after, employeeId, head, open });
      const at = admin.firestore.Timestamp.now();
      const closeOpen = (reason) => {
        for (const id of out.closeVersionIds) tx.update(versions.doc(id), { status: 'rejected', decidedBy: plan.AUTHOR, decidedByName: 'Staff profile', decidedAt: at, decisionReason: reason });
      };
      if (out.action === 'remove') {
        closeOpen(`Removed: ${out.reason}`);
        const patch = { pendingVersionId: null, updatedBy: plan.AUTHOR, updatedAt: at };
        if (head.published) {
          const { versionId, versionNumber } = head.published;
          tx.update(versions.doc(versionId), { status: 'withdrawn', withdrawnBy: plan.AUTHOR, withdrawnByName: 'Staff profile', withdrawnAt: at, withdrawnReason: out.reason });
          Object.assign(patch, { status: 'unpublished', published: null, unpublished: { versionId, versionNumber, by: plan.AUTHOR, byName: 'Staff profile', at, reason: out.reason } });
        }
        tx.update(headRef, patch);
      } else if (out.action === 'submit') {
        closeOpen('Replaced by a newer staff profile');
        const versionRef = versions.doc();
        // Whoever changed the profile shaped this version, so they cannot approve it.
        const changedBy = after.websiteProfile.updatedBy;
        tx.set(versionRef, {
          status: 'submitted',
          ...out.content,
          note: 'From the staff profile.',
          basedOnVersionId: head?.published?.versionId ?? null,
          createdBy: plan.AUTHOR,
          createdAt: at,
          updatedBy: plan.AUTHOR,
          updatedAt: at,
          editorUids: changedBy ? [plan.AUTHOR, changedBy] : [plan.AUTHOR],
          submittedBy: plan.AUTHOR,
          submittedByName: 'Staff profile',
          submittedAt: at,
        });
        tx.set(headRef, {
          type: 'person',
          companyId: out.companyId,
          title: out.content.title,
          source: { employeeId },
          pendingVersionId: versionRef.id,
          ...(head ? {} : { status: 'draft', createdBy: plan.AUTHOR, createdAt: at }),
          updatedBy: plan.AUTHOR,
          updatedAt: at,
        }, { merge: true });
      }
      return out;
    });
    if (outcome.action !== 'none') logger.info('[websitePersonSync]', { employeeId, action: outcome.action, reason: outcome.reason });
  },
);

// The HR card reads the employee, so where a person stands is copied onto their record.
const onWebsitePersonChanged = onDocumentWritten(
  { document: 'website_content/{id}', region: 'europe-west1', memory: '256MiB' },
  async (event) => {
    if (!event.params.id.startsWith('person--')) return;
    const state = plan.websiteStateOf(event.data?.after?.data());
    if (plan.websiteStateOf(event.data?.before?.data()) === state) return;
    await admin.firestore().collection('employees').doc(event.params.id.slice('person--'.length)).update({ websiteState: state })
      .catch((err) => logger.warn('[websitePersonSync] state not recorded', { id: event.params.id, error: err.message }));
  },
);

module.exports = { websitePersonSync, onWebsitePersonChanged };
