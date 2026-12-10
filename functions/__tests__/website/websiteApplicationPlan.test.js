const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../../src/website/lib/websiteApplicationPlan');

const FIELDS = { name: 'Ann', email: 'ann@example.org', role: 'site-engineer', note: 'Hello', consent: 'on' };
const pad = (head) => Buffer.concat([Buffer.from(head), Buffer.alloc(32)]);

test('a CV is judged by its bytes', () => {
  assert.equal(plan.checkCv(pad('%PDF-1.7')).kind.ext, 'pdf');
  assert.equal(plan.checkCv(pad([0xd0, 0xcf, 0x11, 0xe0])).kind.ext, 'doc');
  assert.equal(plan.checkCv(Buffer.concat([pad([0x50, 0x4b, 3, 4]), Buffer.from('word/document.xml')])).kind.ext, 'docx');
  assert.equal(plan.checkCv(pad([0xff, 0xd8, 0xff])).kind.ext, 'jpg');
  assert.equal(plan.checkCv(pad([0x89, 0x50, 0x4e, 0x47])).kind.ext, 'png');
  assert.equal(plan.checkCv(pad('MZ this is a program')).error !== undefined, true);
});

test('a zip that is not a Word document is refused, as is an HTML file named .pdf', () => {
  assert.ok(plan.checkCv(pad([0x50, 0x4b, 3, 4])).error);
  assert.ok(plan.checkCv(pad('<html><script>')).error);
});

test('no CV and an oversized CV are refused', () => {
  assert.ok(plan.checkCv(null).error);
  assert.ok(plan.checkCv(Buffer.alloc(0)).error);
  const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(plan.MAX_CV_BYTES)]);
  assert.match(plan.checkCv(big).error, /5 MB/);
});

test('a filled honeypot is ignored; missing consent is refused', () => {
  assert.deepEqual(plan.parseApplication({ ...FIELDS, website: 'x' }), { ignored: true });
  assert.ok(plan.parseApplication({ ...FIELDS, consent: '' }).error);
});

test('a link must be a web link, so it cannot run script on the HR screen', () => {
  assert.ok(plan.parseApplication({ ...FIELDS, link: 'javascript:alert(1)' }).error);
  assert.equal(plan.parseApplication({ ...FIELDS, link: 'https://a.example' }).application.link, 'https://a.example');
});

test('retention falls back to what the form has promised', () => {
  assert.equal(plan.retentionMonths(undefined), 6);
  assert.equal(plan.retentionMonths({ applicationRetentionMonths: 5 }), 6);
  assert.equal(plan.retentionMonths({ applicationRetentionMonths: 12 }), 12);
});

test('the delete date is the agreed number of months on', () => {
  const start = Date.UTC(2026, 10, 1);
  assert.equal(plan.deleteAfterMs(start, 6), Date.UTC(2027, 4, 1));
});

test('references are ZG- and four digits', () => {
  assert.equal(plan.referenceFor(7), 'ZG-0007');
  assert.equal(plan.referenceFor(12345), 'ZG-12345');
});

test('the notice to HR carries no contact details, note or CV', () => {
  const { application } = plan.parseApplication({ ...FIELDS, phone: '+256700', note: 'private note' });
  const notice = plan.applicationNotice(application, { reference: 'ZG-0001' });
  assert.doesNotMatch(`${notice.title} ${notice.message}`, /ann@example|\+256700|private note|cv\./i);
  assert.equal(notice.actionUrl, '/hr/applications');
});
