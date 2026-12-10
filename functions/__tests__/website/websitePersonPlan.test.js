const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../../src/website/lib/websitePersonPlan');
const { contentProblems } = require('../../src/website/lib/websiteContentPlan');

const employee = (profile = {}, over = {}) => ({
  firstName: 'Ann',
  lastName: 'Okello',
  employmentStatus: 'active',
  subsidiaryId: 'zeus-digital',
  position: { title: 'Director' },
  websiteProfile: { showOnWebsite: true, consentGiven: true, consentRecordedBy: 'hr', consentRecordedAt: { toMillis: () => Date.UTC(2026, 9, 1) }, tier: 'leadership', ...profile },
  ...over,
});
const run = (e, head = null, open = []) => plan.planPersonSync({ employee: e, employeeId: 'e1', head, open });
const linked = (over = {}) => ({ source: { employeeId: 'e1' }, ...over });

test('consent fails closed, and the switch must be on', () => {
  assert.equal(plan.profileDecision(employee({ consentGiven: false })).publish, false);
  assert.equal(plan.profileDecision(employee({ showOnWebsite: false })).publish, false);
  assert.equal(plan.profileDecision(employee()).publish, true);
});

test('someone who has left never appears', () => {
  assert.equal(plan.profileDecision(employee({}, { employmentStatus: 'terminated' })).publish, false);
  assert.equal(plan.profileDecision(employee({}, { isDeleted: true })).publish, false);
});

test('a consented profile goes to approval, in a shape the content rules accept', () => {
  const out = run(employee());
  assert.equal(out.action, 'submit');
  assert.equal(out.companyId, 'zeus-digital');
  assert.deepEqual(contentProblems('person', out.content.title, out.content.data), []);
  assert.equal(out.content.title, 'Ann Okello');
  assert.equal(out.content.data.tier, 'leadership');
  assert.equal(out.content.data.consentDate, '2026-10-01');
});

test('nothing changes when the profile says what is already live or pending', () => {
  const { content } = run(employee());
  assert.equal(run(employee(), linked({ published: content })).action, 'none');
  assert.equal(run(employee(), linked(), [{ id: 'v', status: 'submitted', ...content }]).action, 'none');
});

test('a change closes what was open and submits the new wording', () => {
  const { content } = run(employee());
  const out = run(employee({ role: 'New title' }), linked({ published: content }), [{ id: 'v', status: 'submitted', ...content }]);
  assert.equal(out.action, 'submit');
  assert.deepEqual(out.closeVersionIds, ['v']);
  assert.equal(out.content.data.role, 'New title');
});

test('withdrawing consent removes a live person with no approval, and closes what is open', () => {
  const { content } = run(employee());
  const out = run(employee({ consentGiven: false }), linked({ published: content }), [{ id: 'v', status: 'submitted', ...content }]);
  assert.equal(out.action, 'remove');
  assert.deepEqual(out.closeVersionIds, ['v']);
});

test('a deleted employee comes off', () => {
  const { content } = run(employee());
  assert.equal(plan.planPersonSync({ employee: undefined, employeeId: 'e1', head: linked({ published: content }), open: [] }).action, 'remove');
});

test('a person added by hand is never touched', () => {
  assert.equal(run(employee({ consentGiven: false }), { published: { title: 'Board member' } }).action, 'none');
});

test('nothing to remove is nothing to do', () => {
  assert.equal(run(employee({ consentGiven: false })).action, 'none');
  assert.equal(run(employee({ consentGiven: false }), linked()).action, 'none');
});

test('an unknown brand falls back to the group', () => {
  assert.equal(plan.companyOf({ subsidiaryId: 'labyrinth' }), 'labyrinth');
  assert.equal(plan.companyOf({ subsidiaryId: 'default' }), 'zeus-group');
});

test('the state on an HR profile reads from the website record', () => {
  assert.equal(plan.websiteStateOf(undefined), 'none');
  assert.equal(plan.websiteStateOf({ pendingVersionId: 'v' }), 'pending');
  assert.equal(plan.websiteStateOf({ published: {} }), 'live');
  assert.equal(plan.websiteStateOf({ published: {}, pendingVersionId: 'v' }), 'live_change_pending');
});

test('recording that state, or a payroll edit, is not a reason to look again', () => {
  const e = employee();
  assert.equal(plan.websiteRelevantChange(e, { ...e, websiteState: 'live', salary: 1 }), false);
  assert.equal(plan.websiteRelevantChange(e, { ...e, position: { title: 'MD' } }), true);
  assert.equal(plan.websiteRelevantChange(undefined, e), true);
});
