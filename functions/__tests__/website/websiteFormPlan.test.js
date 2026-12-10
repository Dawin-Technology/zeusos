const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../../src/website/lib/websiteFormPlan');

const FIELDS = { company: 'zeus-digital', name: 'Ann', email: 'Ann@Example.org', message: 'A hospital.' };
const NOW = Date.UTC(2026, 10, 1, 9);

test('a filled honeypot is ignored, before anything else is checked', () => {
  assert.deepEqual(plan.parseEnquiry({ website: 'http://spam' }), { ignored: true });
});

test('an enquiry needs a name, a full email address and a known brand', () => {
  assert.ok(plan.parseEnquiry({ ...FIELDS, name: ' ' }).error);
  assert.ok(plan.parseEnquiry({ ...FIELDS, email: 'a@b' }).error);
  assert.ok(plan.parseEnquiry({ ...FIELDS, company: 'dawin' }).error);
  assert.equal(plan.parseEnquiry(FIELDS).enquiry.email, 'ann@example.org');
});

test('every brand on the form is stamped with its canonical id', () => {
  for (const [key, id] of Object.entries({ group: 'zeus-group', 'zeus-digital': 'zeus-digital', labyrinth: 'labyrinth', 'odd-gorilla': 'odd-gorilla', 'house-of-zeus': 'house-of-zeus', 'zeus-the-agency': 'zeus-the-agency' })) {
    const { enquiry } = plan.parseEnquiry({ ...FIELDS, company: key });
    const lead = plan.planEnquiryLead(enquiry, { key: 'abcd', owner: null, now: new Date(NOW) });
    assert.equal(lead.interestedBrandId, id);
    assert.equal(lead.stage, 'PROSPECT');
    assert.equal(lead.source, 'INBOUND');
    assert.equal(lead.orgId, 'zeus-group');
    assert.equal('ownerUserId' in lead, false);
  }
});

test('the triage owner takes the lead when one is named', () => {
  const { enquiry } = plan.parseEnquiry({ ...FIELDS, organisation: 'Acme' });
  const lead = plan.planEnquiryLead(enquiry, { key: 'abcd', owner: { uid: 'u1', name: 'T' }, now: new Date(NOW) });
  assert.equal(lead.ownerUserId, 'u1');
  assert.equal(lead.name, 'Acme');
  assert.equal(lead.contactName, 'Ann');
});

test('the same message the same day is one enquiry; another day or message is not', () => {
  const { enquiry } = plan.parseEnquiry(FIELDS);
  const key = plan.enquiryKey(enquiry, NOW);
  assert.equal(plan.enquiryKey(enquiry, NOW + 60_000), key);
  assert.notEqual(plan.enquiryKey(enquiry, NOW + 86_400_000), key);
  assert.notEqual(plan.enquiryKey({ ...enquiry, message: 'Other' }, NOW), key);
});

test('the notice opens the lead, and the first activity holds what was written', () => {
  const { enquiry } = plan.parseEnquiry({ ...FIELDS, name: 'Ann\r\nBcc: x@y.z' });
  const notice = plan.enquiryNotice(enquiry, { leadId: plan.leadIdFor('k1') });
  assert.equal(notice.actionUrl, '/crm/lead_web_k1');
  assert.doesNotMatch(notice.title, /[\r\n]/);
  assert.match(notice.message, /^Zeus Digital: A hospital\./);
  const activity = plan.planEnquiryActivity(enquiry, { leadId: 'lead_web_k1', now: new Date(NOW) });
  assert.equal(activity.kind, 'NOTE');
  assert.equal(activity.detail, 'A hospital.');
  assert.equal(activity.leadId, 'lead_web_k1');
});

test('the rate limit counts within the window and starts again after it', () => {
  let stored;
  for (let i = 0; i < plan.RATE_LIMITS.enquiry; i += 1) {
    const out = plan.planRateLimit({ form: 'enquiry', stored, nowMs: NOW });
    assert.equal(out.allowed, true);
    stored = out.patch;
  }
  assert.equal(plan.planRateLimit({ form: 'enquiry', stored, nowMs: NOW }).allowed, false);
  assert.equal(plan.planRateLimit({ form: 'enquiry', stored, nowMs: NOW + plan.RATE_WINDOW_MS }).allowed, true);
});

test('the rate key holds no address', () => {
  assert.doesNotMatch(plan.rateKey('enquiry', '203.0.113.9'), /203/);
});
