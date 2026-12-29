/**
 * handleEnquiry against a stub Firestore: an enquiry is stored once, becomes a
 * CRM lead with its first activity, and tells the triage owner (or parent-org
 * staff when nobody is named). A repeat of the same message does nothing more.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { handleEnquiry } = require('../../src/website/websiteEnquiry');

function stubDb(seed = {}) {
  const docs = new Map(Object.entries(seed));
  const ref = (path) => ({
    path,
    collection: (name) => ({ doc: (id) => ref(`${path}/${name}/${id}`) }),
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    create: async (data) => {
      if (docs.has(path)) throw Object.assign(new Error('Document already exists'), { code: 6 });
      docs.set(path, data);
    },
  });
  return {
    docs,
    doc: (path) => ref(path),
    collection: (name) => ({ doc: (id) => ref(`${name}/${id}`) }),
    batch: () => {
      const ops = [];
      return {
        set: (r, data) => ops.push(() => docs.set(r.path, data)),
        update: (r, data) => ops.push(() => docs.set(r.path, { ...docs.get(r.path), ...data })),
        commit: async () => ops.forEach((op) => op()),
      };
    },
  };
}

const enquiry = { name: 'Amara Client', email: 'amara@client.test', company: 'labyrinth', organisation: 'Client Ltd', phone: '', message: 'We need a launch film.' };
const now = new Date('2026-12-10T09:00:00Z');
const recorder = () => {
  const calls = [];
  return { calls, notifyUser: async (_db, n) => calls.push(['user', n]), notifyAudience: async (_db, n) => calls.push(['audience', n]) };
};

test('an enquiry is stored, becomes a lead with its first activity, and parent-org staff are told', async () => {
  const db = stubDb();
  const notify = recorder();
  const out = await handleEnquiry(db, enquiry, { now, notify });

  assert.equal(out.duplicate, false);
  assert.equal(out.leadId, `lead_web_${out.key}`);
  assert.equal(db.docs.get(`website_enquiries/${out.key}`).leadId, out.leadId);
  const lead = db.docs.get(`crm_leads/${out.leadId}`);
  assert.equal(lead.source, 'INBOUND');
  assert.equal(lead.interestedBrandId, 'labyrinth');
  assert.ok(db.docs.has(`crm_leads/${out.leadId}/activities/enquiry`));
  assert.equal(notify.calls.length, 1);
  assert.equal(notify.calls[0][0], 'audience');
  assert.deepEqual(notify.calls[0][1].audience, { kind: 'parent_org' });
  assert.equal(notify.calls[0][1].actionUrl, `/crm/${out.leadId}`);
});

test('a named triage owner owns the lead and is the one told', async () => {
  const db = stubDb({ 'systemSettings/websiteForms': { triageOwner: { uid: 'u-tess', name: 'Tess' } } });
  const notify = recorder();
  const out = await handleEnquiry(db, enquiry, { now, notify });
  assert.equal(db.docs.get(`crm_leads/${out.leadId}`).ownerUserId, 'u-tess');
  assert.equal(notify.calls[0][0], 'user');
  assert.equal(notify.calls[0][1].userId, 'u-tess');
});

test('the same message sent twice is one enquiry, one lead, one notice', async () => {
  const db = stubDb();
  const notify = recorder();
  await handleEnquiry(db, enquiry, { now, notify });
  const again = await handleEnquiry(db, enquiry, { now: new Date(now.getTime() + 60_000), notify });
  assert.equal(again.duplicate, true);
  assert.equal(notify.calls.length, 1);
  assert.equal([...db.docs.keys()].filter((k) => /^crm_leads\/[^/]+$/.test(k)).length, 1);
});

const brief = {
  enquiryId: 'abcdef12-0000', page: 'digital', services: ['A package'], country: 'Uganda', budget: null,
  package: { id: 'growth', currency: 'USD', shown: { name: 'Growth', price: '$450', version: '1' } },
  replyConsent: { given: true, noticeVersion: 'v1' }, marketingConsent: { given: false, noticeVersion: 'v1' },
};

test('a chosen package is checked against what is published, and costing never reaches the lead', async () => {
  const db = stubDb({ 'website_content/growth': { type: 'package', published: { title: 'Growth', versionNumber: 1, data: { priceUsd: '450', unit: 'a month', costingRef: 'Rate card 4' } } } });
  const out = await handleEnquiry(db, { ...enquiry, brief }, { now, notify: recorder() });
  const lead = db.docs.get(`crm_leads/${out.leadId}`);
  assert.equal(lead.website.package.matches, true);
  assert.doesNotMatch(JSON.stringify([...db.docs].filter(([k]) => !k.startsWith('website_content'))), /Rate card/);
});

test('an unreadable package does not lose the enquiry', async () => {
  const db = stubDb();
  const { collection } = db;
  db.collection = (name) => (name === 'website_content' ? { doc: () => ({ get: async () => { throw new Error('down'); } }) } : collection(name));
  const out = await handleEnquiry(db, { ...enquiry, brief }, { now, notify: recorder() });
  assert.equal(db.docs.get(`crm_leads/${out.leadId}`).website.package.matches, false);
});
