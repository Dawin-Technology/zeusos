const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../../src/website/lib/websiteFormPlan');

const FIELDS = { company: 'zeus-digital', name: 'Ann', email: 'Ann@Example.org', message: 'A hospital.' };
const NOW = Date.UTC(2026, 10, 1, 9);

test('a filled honeypot is ignored, before anything else is checked', () => {
  assert.deepEqual(plan.parseEnquiry({ website: 'http://spam' }), { ignored: true });
});

test('an enquiry needs a name, a way to reply and a known brand', () => {
  assert.ok(plan.parseEnquiry({ ...FIELDS, name: ' ' }).error);
  assert.ok(plan.parseEnquiry({ ...FIELDS, email: 'a@b', phone: '+256 700 000 000' }).error);
  assert.ok(plan.parseEnquiry({ ...FIELDS, email: '', phone: '12345' }).error);
  assert.ok(plan.parseEnquiry({ ...FIELDS, email: '', phone: '+256 700 000 000' }).enquiry);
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

const FORM = {
  ...FIELDS, enquiryId: '0b0f7a52-3c1e-4f1e-9f9b-1d2c3b4a5e6f', page: 'digital', services: 'A package\nMedia', country: 'Kenya', budget: '$1,000 to $5,000',
  packageId: 'growth', packageName: 'Growth', packagePrice: 'KES 58,500', packageCurrency: 'KES', packageVersion: '3',
  replyConsent: 'yes', marketingConsent: '', noticeVersion: 'v1',
};
const HEAD = { type: 'package', published: { title: 'Growth', versionNumber: 3, data: { priceUsd: '450', priceKes: '58500', unit: 'a month', costingRef: 'Rate card 4' } } };

test('the two-step form keeps the brief, and needs consent to reply', () => {
  const { enquiry } = plan.parseEnquiry(FORM);
  assert.deepEqual(enquiry.brief.services, ['A package', 'Media']);
  assert.deepEqual(enquiry.brief.replyConsent, { given: true, noticeVersion: 'v1' });
  assert.equal(enquiry.brief.marketingConsent.given, false);
  assert.ok(plan.parseEnquiry({ ...FORM, replyConsent: '' }).error);
});

test('the shorter form, with no enquiry id, is unchanged', () => {
  const { enquiry } = plan.parseEnquiry(FIELDS);
  assert.equal('brief' in enquiry, false);
  const lead = plan.planEnquiryLead(enquiry, { key: 'k', owner: null, now: new Date(NOW) });
  assert.equal(lead.notes, 'A hospital.');
  assert.equal('website' in lead, false);
});

test('a retry is one enquiry on any day; changed answers are a new one', () => {
  const key = (over) => plan.enquiryKey(plan.parseEnquiry({ ...FORM, ...over }).enquiry, NOW);
  assert.equal(plan.enquiryKey(plan.parseEnquiry(FORM).enquiry, NOW + 3 * 86_400_000), key({}));
  assert.notEqual(key({ message: 'Changed' }), key({}));
  const byPhone = { email: '', message: '', phone: '+254 700 000 001' };
  assert.notEqual(key(byPhone), key({ ...byPhone, phone: '+254 700 000 002' }));
});

test('a package price is trusted only when it is the one published now', () => {
  const chosen = plan.parseEnquiry(FORM).enquiry.brief.package;
  const ok = plan.confirmPackage(chosen, HEAD);
  assert.equal(ok.matches, true);
  assert.deepEqual(ok.published, { name: 'Growth', versionNumber: 3, price: '58500', unit: 'a month' });
  assert.equal(plan.confirmPackage({ ...chosen, shown: { ...chosen.shown, price: 'KES 5' } }, HEAD).matches, false);
  assert.equal(plan.confirmPackage({ ...chosen, shown: { ...chosen.shown, version: '2' } }, HEAD).matches, false);
  assert.equal(plan.confirmPackage(chosen, undefined).matches, false);
  assert.equal(plan.confirmPackage(chosen, { ...HEAD, type: 'project' }).published, null);
});

test('a phone-only lead has no email, and staff can read the brief', () => {
  const { enquiry } = plan.parseEnquiry({ ...FORM, email: '', phone: '+254 700 000 001', marketingConsent: 'yes' });
  enquiry.brief.package = plan.confirmPackage(enquiry.brief.package, undefined);
  const lead = plan.planEnquiryLead(enquiry, { key: 'k', owner: null, now: new Date(NOW) });
  assert.equal('contactEmail' in lead, false);
  assert.deepEqual(lead.tags, ['website-enquiry', 'brand:zeus-digital', 'country:KE', 'package']);
  assert.match(lead.notes, /Needs: A package, Media\nCountry: Kenya/);
  assert.match(lead.notes, /Check the package price before quoting/);
  assert.equal(lead.website.page, 'digital');
  assert.equal(lead.currency, 'KES');
});
