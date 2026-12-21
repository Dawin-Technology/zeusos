/**
 * Client admin callables — spec §4.2.
 *
 *   upsertClient   (create + edit; AM only)
 *
 * Clients are the parent's customers; `clients/{clientId}` is a parent-org
 * resource. Layer-2 (CFn) rejection of SUBSIDIARY principals via
 * `assertParentOrgPrincipal`. Firestore writes go through Admin SDK
 * inside the CFn so the strict `clients/{clientId}` (4132) rule's
 * `allow write: if false` is bypassed (the legacy rule at 2144 also
 * allows authenticated writes, but we route through the CFn so the
 * audit / commercial-gravity invariants stay enforced).
 */

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { ALLOWED_ORIGINS } = require('../config/cors');
const { assertCommercialPrincipal, assertClientCreator } = require('../assignment/lib/auth');
const { planClientBrand } = require('./lib/clientBrand');
const { ulid } = require('../platform/ulid');

const PARENT_ORG_ID = 'zeus-group';
const VALID_CURRENCIES = ['UGX', 'USD', 'KES', 'EUR', 'GBP'];

exports.upsertClient = onCall(
  { cors: ALLOWED_ORIGINS, region: 'europe-west1' },
  async (request) => {
    const data = request.data || {};
    const {
      id,
      name,
      code,
      billingCurrency,
      sector,
      status,
      contacts,
      relationshipManagerUserId,
      notes,
      // ADR-2026-05-25 §2.Q2 — primaryBrandId is the home brand for this
      // client's commercial relationship. New clients default to the
      // caller's homeOrgId (or PARENT_ORG_ID for group AMs).
      primaryBrandId,
    } = data;

    // ADR-2026-05-25 §2.Q2 — auth gate depends on create vs edit:
    //  • CREATE (no id): a group AM, or a brand's own AD
    //    (assertClientCreator, TECH-DEL-2026-0058). A brand AD's client is
    //    always homed on their brand.
    //  • EDIT (id supplied): home brand of the existing client OR
    //    parent-org. Only the group may move a client to another brand.
    let uid;
    let user;
    let creatorScope = null;
    if (id) {
      ({ uid, user } = await assertCommercialPrincipal(request.auth, id));
    } else {
      ({ uid, user, scope: creatorScope } = await assertClientCreator(request.auth));
    }

    if (!name || typeof name !== 'string') {
      throw new HttpsError('invalid-argument', 'name is required.');
    }
    if (!billingCurrency || !VALID_CURRENCIES.includes(billingCurrency)) {
      throw new HttpsError('invalid-argument', `billingCurrency must be one of ${VALID_CURRENCIES.join(', ')}.`);
    }
    if (contacts && !Array.isArray(contacts)) {
      throw new HttpsError('invalid-argument', 'contacts must be an array.');
    }

    const db = getFirestore();
    const clientId = id || `client_${ulid()}`;
    const ref = db.doc(`clients/${clientId}`);
    const snap = await ref.get();

    // ADR-2026-05-25 §2.Q2 — resolve the home brand (lib/clientBrand.js).
    let editorIsParent = true;
    if (snap.exists && primaryBrandId && primaryBrandId !== snap.data().primaryBrandId) {
      // A brand AD passed assertCommercialPrincipal on their own client;
      // moving it to another brand is the group's call.
      try {
        ({ scope: creatorScope } = await assertClientCreator(request.auth));
      } catch {
        creatorScope = { kind: 'none' };
      }
      editorIsParent = creatorScope.kind === 'parent';
    }
    const brandPlan = planClientBrand({
      requested: primaryBrandId || null,
      existing: snap.exists ? snap.data().primaryBrandId || null : null,
      exists: snap.exists,
      creatorScope,
      editorIsParent,
      callerHomeOrgId: (user && user.homeOrgId) || null,
      parentOrgId: PARENT_ORG_ID,
    });
    if (!brandPlan.ok) {
      throw new HttpsError('permission-denied', brandPlan.error);
    }
    const resolvedPrimaryBrand = brandPlan.primaryBrandId;

    const payload = {
      id: clientId,
      parentOrgId: PARENT_ORG_ID,
      primaryBrandId: resolvedPrimaryBrand,
      name,
      code: code || null,
      billingCurrency,
      sector: sector || null,
      status: status || (snap.exists ? snap.data().status : 'PROSPECT'),
      contacts: contacts || [],
      relationshipManagerUserId: relationshipManagerUserId || null,
      notes: notes || null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: uid,
    };
    if (!snap.exists) {
      payload.createdAt = FieldValue.serverTimestamp();
      payload.createdBy = uid;
    }

    await ref.set(payload, { merge: true });
    return { id: clientId, status: payload.status };
  },
);
