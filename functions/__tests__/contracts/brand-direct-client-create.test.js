const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const stub = require('../assignment/_firestore-stub');

let _adminDb;
const origLoad = Module._load;
Module._load = function patched(request, ...rest) {
  if (request === 'firebase-admin/firestore') {
    return {
      getFirestore: () => _adminDb,
      FieldValue: stub.FieldValueStub,
    };
  }
  if (request === 'firebase-functions/v2/https') {
    const real = origLoad.call(this, request, ...rest);
    return {
      HttpsError: real.HttpsError,
      onCall: (_opts, maybeHandler) => {
        const handler = typeof _opts === 'function' ? _opts : maybeHandler;
        return (req) => handler(req);
      },
    };
  }
  return origLoad.call(this, request, ...rest);
};

const { db: stubDb } = stub.makeFirestore();
_adminDb = stubDb;

const clientAdmin = require('../../src/contracts/clientAdmin');
const { commercialScopeOf } = require('../../src/assignment/lib/auth');
const { planClientBrand } = require('../../src/contracts/lib/clientBrand');

stubDb._seed('organizations/zeus-group', { id: 'zeus-group', kind: 'PARENT' });
stubDb._seed('organizations/zeus-the-agency', { id: 'zeus-the-agency', kind: 'SUBSIDIARY' });
stubDb._seed('organizations/labyrinth', { id: 'labyrinth', kind: 'SUBSIDIARY' });

const AD_UID = 'user_brand_ad';
stubDb._seed(`users/${AD_UID}`, {
  uid: AD_UID, homeOrgId: 'zeus-the-agency', globalRole: 'manager', isActive: true,
  subsidiaryAccess: [{ subsidiaryId: 'zeus-the-agency', hasAccess: true }],
});
const AM_UID = 'user_group_am';
stubDb._seed(`users/${AM_UID}`, {
  uid: AM_UID, homeOrgId: 'zeus-group', globalRole: 'manager', isActive: true,
  subsidiaryAccess: [{ subsidiaryId: 'zeus-group', hasAccess: true }],
});
const MEMBER_UID = 'user_brand_member';
stubDb._seed(`users/${MEMBER_UID}`, {
  uid: MEMBER_UID, homeOrgId: 'zeus-the-agency', globalRole: 'member', isActive: true,
});

const adAuth = { uid: AD_UID, token: { email: 'ad@zeus.test' } };
const amAuth = { uid: AM_UID, token: { email: 'am@zeus.test' } };
const memberAuth = { uid: MEMBER_UID, token: { email: 'm@zeus.test' } };

const denied = (p) => assert.rejects(p, (err) => err.code === 'permission-denied');

test('a brand AD creates a client homed on their own brand', async () => {
  const res = await clientAdmin.upsertClient({ auth: adAuth, data: { name: 'Acme', billingCurrency: 'UGX' } });
  const snap = await stubDb.doc(`clients/${res.id}`).get();
  assert.equal(snap.data().primaryBrandId, 'zeus-the-agency');
  assert.equal(snap.data().createdBy, AD_UID);
});

test('a brand AD cannot create a client for another brand', async () => {
  await denied(clientAdmin.upsertClient({
    auth: adAuth, data: { name: 'Other', billingCurrency: 'UGX', primaryBrandId: 'labyrinth' },
  }));
});

test('a brand AD edits their client but cannot move it to another brand', async () => {
  const { id } = await clientAdmin.upsertClient({ auth: adAuth, data: { name: 'Mine', billingCurrency: 'USD' } });
  await clientAdmin.upsertClient({ auth: adAuth, data: { id, name: 'Mine Ltd', billingCurrency: 'USD' } });
  assert.equal((await stubDb.doc(`clients/${id}`).get()).data().name, 'Mine Ltd');
  await denied(clientAdmin.upsertClient({
    auth: adAuth, data: { id, name: 'Mine Ltd', billingCurrency: 'USD', primaryBrandId: 'labyrinth' },
  }));
  assert.equal((await stubDb.doc(`clients/${id}`).get()).data().primaryBrandId, 'zeus-the-agency');
});

test('a group AM creates for any brand and may move a client', async () => {
  const { id } = await clientAdmin.upsertClient({
    auth: amAuth, data: { name: 'Group pick', billingCurrency: 'KES', primaryBrandId: 'labyrinth' },
  });
  assert.equal((await stubDb.doc(`clients/${id}`).get()).data().primaryBrandId, 'labyrinth');
  await clientAdmin.upsertClient({
    auth: amAuth, data: { id, name: 'Group pick', billingCurrency: 'KES', primaryBrandId: 'zeus-the-agency' },
  });
  assert.equal((await stubDb.doc(`clients/${id}`).get()).data().primaryBrandId, 'zeus-the-agency');
});

test('a brand member (no selling role) still cannot create a client', async () => {
  await denied(clientAdmin.upsertClient({ auth: memberAuth, data: { name: 'Nope', billingCurrency: 'USD' } }));
});

test('commercialScopeOf: brand admin is brand-scoped, not parent', () => {
  assert.deepEqual(
    commercialScopeOf({}, { homeOrgId: 'labyrinth', globalRole: 'admin' }, 'SUBSIDIARY'),
    { kind: 'brand', brandId: 'labyrinth' },
  );
  assert.deepEqual(commercialScopeOf({}, { homeOrgId: 'zeus-group', globalRole: 'member' }, 'PARENT'), { kind: 'parent' });
  assert.deepEqual(commercialScopeOf({}, { homeOrgId: 'labyrinth', globalRole: 'manager', isActive: false }, 'SUBSIDIARY'), { kind: 'none' });
  assert.deepEqual(commercialScopeOf({}, { homeOrgId: 'labyrinth', globalRole: 'admin' }, null), { kind: 'none' });
  assert.deepEqual(
    commercialScopeOf({}, { globalRole: 'owner', subsidiaryAccess: [{ subsidiaryId: 'zeus-group', hasAccess: true }] }, null),
    { kind: 'parent' },
  );
});

test('planClientBrand keeps an existing brand when none is asked for', () => {
  assert.deepEqual(
    planClientBrand({ requested: null, existing: 'labyrinth', exists: true, creatorScope: null, editorIsParent: false, callerHomeOrgId: 'x', parentOrgId: 'zeus-group' }),
    { ok: true, primaryBrandId: 'labyrinth' },
  );
});
