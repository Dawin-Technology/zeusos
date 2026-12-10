const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../../src/hr-central/lib/jobPositionPlan');
const { contentProblems } = require('../../src/website/lib/websiteContentPlan');

const actor = { uid: 'hr1' };
const input = { title: 'QS Lead', roleProfileId: 'rp_1', companyId: 'zeus-digital', place: 'Kampala', employmentType: 'Contract', summary: 'Lead the costing.', do: ['one', ' ', 'two'] };
const saved = (over = {}) => ({ ...plan.planSave({ input, actor, at: 1 }), number: 'JOB-ZD-2026-001', ...over });
const open = (over = {}) => saved({ status: 'open', postOnWebsite: true, ...over });
const sync = (position, head = null, versions = []) => plan.planAdvertSync({ position, positionId: 'p1', head, open: versions });

test('a new position starts as a draft with server-owned fields the caller cannot set', () => {
  const out = plan.planSave({ input: { ...input, status: 'open', applicationCount: 99, number: 'X' }, actor, at: 1 });
  assert.equal(out.status, 'draft');
  assert.equal(out.applicationCount, 0);
  assert.equal(out.number, undefined);
  assert.deepEqual(out.do, ['one', 'two']);
});

test('a position needs a title and a known brand, and its brand never changes', () => {
  assert.throws(() => plan.planSave({ input: { ...input, title: ' ' }, actor, at: 1 }), /title/);
  assert.throws(() => plan.planSave({ input: { ...input, companyId: 'finishes' }, actor, at: 1 }), /brand/);
  assert.throws(() => plan.planSave({ existing: saved(), input: { ...input, companyId: 'labyrinth' }, actor, at: 1 }), /brand cannot change/);
});

test('a role profile is an id or nothing, never a path', () => {
  assert.equal(plan.planSave({ input, actor, at: 1 }).roleProfileId, 'rp_1');
  assert.equal(plan.planSave({ input: { ...input, roleProfileId: '' }, actor, at: 1 }).roleProfileId, null);
  assert.throws(() => plan.planSave({ input: { ...input, roleProfileId: 'a/b' }, actor, at: 1 }), /role profile/);
});

test('a filled position no longer changes; an open one keeps what it needs', () => {
  assert.throws(() => plan.planSave({ existing: saved({ status: 'filled' }), input, actor, at: 1 }), /filled/);
  assert.throws(() => plan.planSave({ existing: open(), input: { ...input, summary: '' }, actor, at: 1 }), /Summary/);
});

test('status moves only along the allowed paths', () => {
  const move = (status, next) => plan.planStatus({ existing: saved({ status }), next, actor, at: 1 }).status;
  assert.equal(move('draft', 'open'), 'open');
  assert.equal(move('open', 'filled'), 'filled');
  assert.equal(move('closed', 'open'), 'open');
  assert.throws(() => move('filled', 'open'), /cannot become/);
  assert.throws(() => move('draft', 'filled'), /cannot become/);
  assert.throws(() => plan.planStatus({ existing: saved({ summary: '' }), next: 'open', actor, at: 1 }), /Summary/);
});

test('only an open position can be posted', () => {
  assert.throws(() => plan.planPost({ existing: saved(), post: true, actor, at: 1 }), /Open the position/);
  assert.equal(plan.planPost({ existing: open(), post: true, actor, at: 1 }).postOnWebsite, true);
});

test('numbers carry the company and year', () => {
  assert.equal(plan.positionNumber('house-of-zeus', 2026, 7), 'JOB-HOZ-2026-007');
});

test('posting submits an advert the content rules accept, carrying the position id', () => {
  const out = sync(open());
  assert.equal(out.action, 'submit');
  assert.deepEqual(contentProblems('role', out.content.title, out.content.data), []);
  assert.equal(out.content.data.positionId, 'p1');
  assert.equal(out.companyId, 'zeus-digital');
});

test('an open position not posted, or a draft, puts nothing on the site', () => {
  assert.equal(sync(open({ postOnWebsite: false })).action, 'none');
  assert.equal(sync(saved({ postOnWebsite: true })).action, 'none');
});

test('unchanged wording is not resubmitted', () => {
  const { content } = sync(open());
  assert.equal(sync(open(), { published: content }).action, 'none');
  assert.equal(sync(open(), {}, [{ id: 'v', status: 'submitted', ...content }]).action, 'none');
});

test('changed wording closes what was open and goes for approval', () => {
  const { content } = sync(open());
  const out = sync(open({ summary: 'New' }), { published: content }, [{ id: 'v', status: 'submitted', ...content }]);
  assert.equal(out.action, 'submit');
  assert.deepEqual(out.closeVersionIds, ['v']);
});

test('closing, filling, unposting or deleting removes the advert with no approval', () => {
  const { content } = sync(open());
  const head = { published: content };
  for (const position of [open({ status: 'closed' }), open({ status: 'filled' }), open({ postOnWebsite: false }), undefined]) {
    assert.equal(sync(position, head).action, 'remove');
  }
  assert.equal(sync(open({ status: 'closed' }), {}, [{ id: 'v', status: 'submitted', ...content }]).action, 'remove');
});

test('advert state reads from the website record', () => {
  assert.equal(plan.advertStateOf(undefined), 'none');
  assert.equal(plan.advertStateOf({ pendingVersionId: 'v' }), 'pending');
  assert.equal(plan.advertStateOf({ published: {} }), 'live');
  assert.equal(plan.advertStateOf({ published: {}, pendingVersionId: 'v' }), 'live_change_pending');
});

test('a position past its closing date, in Kampala, is due to close', () => {
  const at = Date.UTC(2026, 10, 2, 22); // already 3 November in Kampala
  assert.equal(plan.isPastClosing(open({ closes: '2026-11-02' }), at), true);
  assert.equal(plan.isPastClosing(open({ closes: '2026-11-03' }), at), false);
  assert.equal(plan.isPastClosing(open({ closes: null }), at), false);
  assert.equal(plan.isPastClosing(open({ status: 'closed', closes: '2020-01-01' }), at), false);
});

test('an application link comes from the record, not the form', () => {
  const link = plan.applicationLink('p1', open({ title: 'Real title' }));
  assert.equal(link.roleTitle, 'Real title');
  assert.equal(link.positionNumber, 'JOB-ZD-2026-001');
  assert.equal(link.receivedAfterClose, false);
});

test('an application is never refused over its link', () => {
  assert.equal(plan.applicationLink('p1', open({ status: 'closed' })).receivedAfterClose, true);
  assert.equal(plan.applicationLink('gone', undefined).positionId, null);
  assert.equal(plan.applicationLink('../x', open()).positionId, null);
  assert.equal(plan.applicationLink('p1', saved()).positionId, null);
  assert.equal(plan.applicationLink('', undefined).positionId, null);
});

test('relinking moves the counts, and an unchanged link changes nothing', () => {
  const out = plan.planRelink({ application: { positionId: 'a' }, positionId: 'b', position: open(), actor, at: 1 });
  assert.equal(out.decrement, 'a');
  assert.equal(out.increment, 'b');
  assert.equal(out.patch.positionNumber, 'JOB-ZD-2026-001');
  assert.equal(plan.planRelink({ application: { positionId: 'a' }, positionId: 'a', position: open(), actor, at: 1 }).unchanged, true);
  assert.equal(plan.planRelink({ application: { positionId: 'a' }, positionId: null, actor, at: 1 }).patch.positionId, null);
  assert.throws(() => plan.planRelink({ application: {}, positionId: 'b', position: saved(), actor, at: 1 }), /Open the position/);
});
