/**
 * Website content policy — what can be submitted, who can approve it, and what
 * publishing and unpublishing change.
 */

const test = require('node:test');
const assert = require('node:assert');

const {
  CONTENT_TYPES,
  REQUIRED_FIELDS,
  contentProblems,
  planSaveDraft,
  planDiscardDraft,
  planSubmit,
  isCeoException,
  planApprove,
  planReject,
  planUnpublish,
} = require('../../src/website/lib/websiteContentPlan');

const AT = 'at';
const author = { uid: 'author', name: 'Author' };
const editor = { uid: 'editor', name: 'Editor' };
const approver = { uid: 'approver', name: 'Approver' };
const figure = { value: '40', label: 'Projects', source: 'ZeusOS', asOf: '2026-10-30' };
const draft = (over = {}) => ({ status: 'draft', title: 'Projects delivered', data: figure, createdBy: 'author', updatedBy: 'author', editorUids: ['author'], ...over });
const submitted = (over = {}) => draft({ status: 'submitted', submittedBy: 'author', ...over });
const head = (over = {}) => ({ type: 'figure', companyId: 'zeus-group', ...over });
const pending = (over = {}) => head({ pendingVersionId: 'v1', ...over });
const code = (c) => (err) => err.code === c;

test('every content type declares what it requires', () => {
  assert.deepStrictEqual(Object.keys(REQUIRED_FIELDS).sort(), [...CONTENT_TYPES].sort());
});

test('content problems name each missing field', () => {
  assert.deepStrictEqual(contentProblems('figure', 'T', figure), []);
  assert.deepStrictEqual(contentProblems('figure', ' ', { ...figure, source: '' }), ['A title is required.', 'source is required.']);
  assert.deepStrictEqual(contentProblems('nope', 'T', {}), ['Unknown content type: nope.']);
});

test('a person cannot be submitted without consent on record', () => {
  const problems = contentProblems('person', 'Name', { role: 'CFO' });
  assert.deepStrictEqual(problems, ['consentRecordedBy is required.', 'consentDate is required.']);
});

test('a role closing date must be a date, or absent', () => {
  const base = { place: 'Kampala', employmentType: 'Full-time', summary: 'S' };
  assert.deepStrictEqual(contentProblems('role', 'T', { ...base, closes: null }), []);
  assert.deepStrictEqual(contentProblems('role', 'T', { ...base, closes: '2026-11-01' }), []);
  assert.strictEqual(contentProblems('role', 'T', { ...base, closes: 'soon' }).length, 1);
});

test('submit moves a valid draft to awaiting approval', () => {
  const out = planSubmit({ head: head(), version: draft(), versionId: 'v1', actor: author, at: AT });
  assert.strictEqual(out.versionPatch.status, 'submitted');
  assert.strictEqual(out.versionPatch.submittedBy, 'author');
  assert.deepStrictEqual(out.headPatch, { pendingVersionId: 'v1' });
});

test('the named approver may approve their own advert, staff profile or page, and nothing else they shaped', () => {
  const version = submitted({ data: { place: 'Kampala', employmentType: 'Contract', summary: 'S' }, title: 'Job', editorUids: ['ceo'] });
  const advert = pending({ type: 'role', source: { positionId: 'p1' } });
  const args = { version, versionId: 'v1', at: AT, actor: { uid: 'ceo', name: 'CEO' } };
  const out = planApprove({ ...args, head: advert, advertApproverUid: 'ceo' });
  assert.equal(out.versionPatch.status, 'published');
  assert.equal(out.versionPatch.selfApprovedAs, 'named_approver');
  // Unset, someone else named, or an advert with no position.
  assert.throws(() => planApprove({ ...args, head: advert }), code('self_approval'));
  assert.throws(() => planApprove({ ...args, head: advert, advertApproverUid: 'other' }), code('self_approval'));
  assert.throws(() => planApprove({ ...args, head: pending({ type: 'role' }), advertApproverUid: 'ceo' }), code('self_approval'));
  const person = submitted({ data: { role: 'CEO', consentRecordedBy: 'HR', consentDate: '2026-10-17' }, title: 'Ann', editorUids: ['ceo'] });
  assert.equal(planApprove({ ...args, version: person, head: pending({ type: 'person', source: { employeeId: 'e1' } }), advertApproverUid: 'ceo' }).versionPatch.selfApprovedAs, 'named_approver');
  // A person typed by hand, a company, a project: still a second person.
  assert.throws(() => planApprove({ ...args, version: person, head: pending({ type: 'person' }), advertApproverUid: 'ceo' }), code('self_approval'));
  assert.throws(() => planApprove({ ...args, head: pending({ type: 'company' }), advertApproverUid: 'ceo' }), code('self_approval'));
  assert.throws(() => planApprove({ ...args, head: pending({ type: 'project' }), advertApproverUid: 'ceo' }), code('self_approval'));
  // A page takes the exception too, and the someone-else case on it stays refused for a non-CEO.
  assert.equal(isCeoException({ type: 'template' }, { uid: 'ceo' }, 'ceo'), true);
  assert.equal(isCeoException({ type: 'template' }, { uid: 'other' }, 'ceo'), false);
  // Someone else approving is not stamped as the exception.
  assert.equal(planApprove({ ...args, head: advert, actor: approver, advertApproverUid: 'ceo' }).versionPatch.selfApprovedAs, undefined);
});

test('submit refuses a non-draft, a second pending version and incomplete content', () => {
  const args = { versionId: 'v1', actor: author, at: AT };
  assert.throws(() => planSubmit({ ...args, head: head(), version: submitted() }), code('wrong_state'));
  assert.throws(() => planSubmit({ ...args, head: pending({ pendingVersionId: 'v0' }), version: draft() }), code('wrong_state'));
  assert.throws(() => planSubmit({ ...args, head: head(), version: draft({ data: {} }) }), code('invalid'));
  assert.throws(() => planSubmit({ ...args, head: null, version: draft() }), code('not_found'));
});

test('nobody who shaped a version can approve it', () => {
  const version = submitted({ updatedBy: 'editor', editorUids: ['author', 'editor', 'middle'], submittedBy: 'submitter' });
  const args = { head: pending(), version, versionId: 'v1', at: AT };
  for (const uid of ['author', 'editor', 'middle', 'submitter']) {
    assert.throws(() => planApprove({ ...args, actor: { uid } }), code('self_approval'), uid);
  }
  assert.ok(planApprove({ ...args, actor: approver }));
});

test('approve freezes the content on the head and numbers the version', () => {
  const out = planApprove({ head: pending({ latestVersion: 2 }), version: submitted(), versionId: 'v1', actor: approver, at: AT });
  assert.strictEqual(out.versionPatch.status, 'published');
  assert.strictEqual(out.versionPatch.versionNumber, 3);
  assert.strictEqual(out.headPatch.status, 'published');
  assert.strictEqual(out.headPatch.pendingVersionId, null);
  assert.strictEqual(out.headPatch.latestVersion, 3);
  assert.deepStrictEqual(out.headPatch.published.data, figure);
  assert.strictEqual(out.headPatch.published.approvedBy, 'approver');
  assert.strictEqual(out.supersededVersionId, null);
});

test('a project publishes with or without its story, paragraphs kept as written', () => {
  const story = { challenge: 'First.\n\nSecond.', idea: 'One line.', work: 'Film.\n\nRadio.' };
  for (const data of [{ meta: 'Launch' }, { meta: 'Launch', ...story }]) {
    const saved = planSaveDraft({ input: { type: 'project', companyId: 'zeus-digital', title: 'Wave', data }, contentId: 'c1', versionId: 'v1', isNewVersion: true, actor: author, at: AT });
    const project = { ...saved.headWrite, pendingVersionId: 'v1' };
    planSubmit({ head: saved.headWrite, version: saved.versionWrite, versionId: 'v1', actor: author, at: AT });
    const out = planApprove({ head: project, version: { ...saved.versionWrite, status: 'submitted', submittedBy: 'author' }, versionId: 'v1', actor: approver, at: AT });
    assert.deepStrictEqual(out.headPatch.published.data, data);
  }
});

test('approve supersedes the version it replaces', () => {
  const out = planApprove({ head: pending({ published: { versionId: 'v0' } }), version: submitted(), versionId: 'v1', actor: approver, at: AT });
  assert.strictEqual(out.supersededVersionId, 'v0');
});

test('approve refuses a version that is not the pending one', () => {
  const args = { actor: approver, at: AT };
  assert.throws(() => planApprove({ ...args, head: pending({ pendingVersionId: 'v9' }), version: submitted(), versionId: 'v1' }), code('wrong_state'));
  assert.throws(() => planApprove({ ...args, head: pending(), version: draft(), versionId: 'v1' }), code('wrong_state'));
});

test('reject needs a reason, clears pending and leaves what is published alone', () => {
  const args = { head: pending({ published: { versionId: 'v0' } }), version: submitted(), versionId: 'v1', actor: author, at: AT };
  assert.throws(() => planReject({ ...args, reason: ' ' }), code('invalid'));
  const out = planReject({ ...args, reason: 'Wrong figure' });
  assert.strictEqual(out.versionPatch.status, 'rejected');
  assert.strictEqual(out.versionPatch.decisionReason, 'Wrong figure');
  assert.deepStrictEqual(out.headPatch, { pendingVersionId: null });
  assert.strictEqual(out.supersededVersionId, null);
});

test('unpublish needs a reason, removes the published copy and records why', () => {
  const published = { versionId: 'v3', versionNumber: 3 };
  const args = { head: head({ published }), actor: editor, at: AT };
  assert.throws(() => planUnpublish({ ...args, reason: '' }), code('invalid'));
  assert.throws(() => planUnpublish({ ...args, head: head(), reason: 'x' }), code('wrong_state'));
  const out = planUnpublish({ ...args, reason: 'Out of date' });
  assert.strictEqual(out.withdrawnVersionId, 'v3');
  assert.strictEqual(out.versionPatch.status, 'withdrawn');
  assert.strictEqual(out.headPatch.published, null);
  assert.strictEqual(out.headPatch.status, 'unpublished');
  assert.strictEqual(out.headPatch.unpublished.reason, 'Out of date');
});

const saveArgs = (over = {}) => ({ head: null, version: null, input: { type: 'figure', companyId: 'zeus-group', title: ' T ', data: figure }, contentId: 'c', versionId: 'v', isNewVersion: true, actor: author, at: AT, ...over });

test('saving a new item creates its head and first draft', () => {
  const out = planSaveDraft(saveArgs());
  assert.strictEqual(out.headWrite.type, 'figure');
  assert.strictEqual(out.headWrite.title, 'T');
  assert.strictEqual(out.versionWrite.status, 'draft');
  assert.deepStrictEqual(out.versionWrite.editorUids, ['author']);
});

test('a new item needs a known type, a registry company, a title and data', () => {
  const bad = (input) => saveArgs({ input: { type: 'figure', companyId: 'zeus-group', title: 'T', data: {}, ...input } });
  assert.throws(() => planSaveDraft(bad({ type: 'blog' })), code('invalid'));
  assert.throws(() => planSaveDraft(bad({ companyId: 'finishes' })), code('invalid'));
  assert.throws(() => planSaveDraft(bad({ title: ' ' })), code('invalid'));
  assert.throws(() => planSaveDraft(bad({ data: null })), code('invalid'));
  assert.throws(() => planSaveDraft(bad({ contentId: 'gone' })), code('not_found'));
});

test('saving over an existing item cannot change its type, company or published copy', () => {
  const out = planSaveDraft(saveArgs({ head: head({ published: { versionId: 'v0' } }), input: { type: 'figure', companyId: 'labyrinth', title: 'New', data: figure } }));
  assert.deepStrictEqual(Object.keys(out.headWrite).sort(), ['title', 'updatedAt', 'updatedBy']);
});

test('editing a draft adds the editor and keeps the author', () => {
  const out = planSaveDraft(saveArgs({ head: head(), version: draft(), isNewVersion: false, actor: editor }));
  assert.deepStrictEqual(out.versionWrite.editorUids, ['author', 'editor']);
  assert.strictEqual(out.versionWrite.updatedBy, 'editor');
  assert.ok(!('status' in out.versionWrite));
  assert.ok(!('createdBy' in out.versionWrite));
  const again = planSaveDraft(saveArgs({ head: head(), version: draft(), isNewVersion: false }));
  assert.deepStrictEqual(again.versionWrite.editorUids, ['author']);
});

test('only a draft can be edited', () => {
  for (const status of ['submitted', 'published', 'rejected', 'superseded', 'withdrawn']) {
    assert.throws(() => planSaveDraft(saveArgs({ head: head(), version: draft({ status }), isNewVersion: false })), code('wrong_state'), status);
  }
  assert.throws(() => planSaveDraft(saveArgs({ head: head(), version: null, isNewVersion: false })), code('not_found'));
});

test('a draft is discarded by a contributor or an admin, and nothing else is discarded', () => {
  const args = { head: head(), version: draft() };
  assert.ok(planDiscardDraft({ ...args, actor: author }));
  assert.ok(planDiscardDraft({ ...args, actor: { uid: 'x', isAdmin: true } }));
  assert.throws(() => planDiscardDraft({ ...args, actor: approver }), code('not_allowed'));
  assert.throws(() => planDiscardDraft({ head: head(), version: submitted(), actor: author }), code('wrong_state'));
});

const plan = require('../../src/website/lib/websiteContentPlan');
const SECTIONS = require('../../src/website/lib/websiteSections.json');
const contactPage = (over = {}) => ({
  pageKey: 'contact',
  sections: [{ id: 'form', type: 'contact_form', settings: { title: 'Start' }, ...over }],
});

test('a page layout is checked against the section registry', () => {
  assert.deepEqual(plan.contentProblems('template', 'Contact', contactPage()), []);
  assert.match(plan.contentProblems('template', 'X', { pageKey: 'nope', sections: [] }).join(), /Unknown page/);
  const page = { pageKey: 'contact', sections: [...contactPage().sections, { id: 'x', type: 'made_up', settings: {} }] };
  assert.match(plan.contentProblems('template', 'X', page).join(), /Unknown section type/);
});

test('a locked section cannot be dropped or hidden', () => {
  assert.match(plan.contentProblems('template', 'X', { pageKey: 'contact', sections: [] }).join(), /must stay/);
  assert.match(plan.contentProblems('template', 'X', contactPage({ hidden: true })).join(), /cannot be hidden/);
});

test('a section may only sit on the pages it was designed for', () => {
  const page = contactPage();
  page.sections.push({ id: 'h', type: 'hero', settings: { line1: 'a', line2: 'b', intro: 'c' }, blocks: [{ word: 'w' }] });
  assert.match(plan.contentProblems('template', 'X', page).join(), /cannot be used/);
});

test('required settings and blocks are enforced, and ids are unique', () => {
  assert.match(plan.contentProblems('template', 'X', contactPage({ settings: {} })).join(), /Heading is required/);
  const hero = { id: 'h', type: 'hero', settings: { line1: 'a', line2: 'b', intro: 'c' }, blocks: [] };
  assert.match(plan.contentProblems('template', 'X', { pageKey: 'home', sections: [hero] }).join(), /at least 1/);
  const dup = contactPage();
  dup.sections.push({ ...dup.sections[0] });
  assert.match(plan.contentProblems('template', 'X', dup).join(), /needs its own id/);
});

test('links must name a published item of the right type', () => {
  const data = { pageKey: 'approach', sections: [{ id: 'l', type: 'letter', settings: { signerRef: 'p1' } }] };
  const refs = plan.templateRefs(data);
  assert.deepEqual(refs.map((r) => [r.id, r.type]), [['p1', 'person']]);
  assert.match(plan.refProblems(refs, {}).join(), /no longer exists/);
  assert.match(plan.refProblems(refs, { p1: { type: 'figure', published: {} } }).join(), /must link to a person/);
  assert.match(plan.refProblems(refs, { p1: { type: 'person', title: 'Ann' } }).join(), /not published/);
  assert.deepEqual(plan.refProblems(refs, { p1: { type: 'person', published: {} } }), []);
});

test('a template cannot be approved over a broken link', () => {
  const version = { status: 'submitted', title: 'Way', createdBy: 'a', data: { pageKey: 'approach', sections: [{ id: 'l', type: 'letter', settings: { signerRef: 'gone' } }] } };
  const head = { type: 'template', pendingVersionId: 'v1' };
  assert.throws(() => plan.planApprove({ head, version, versionId: 'v1', actor: { uid: 'b' }, at: 1, refHeads: {} }), /no longer exists/);
});

test('a page has one template id, and only a known page has one', () => {
  assert.equal(plan.templateContentId('home'), 'page--home');
  assert.throws(() => plan.templateContentId('../x'), /Unknown page/);
});

test('every section type names only real pages, and every page can be built', () => {
  for (const [key, type] of Object.entries(SECTIONS.types)) {
    for (const page of type.pages) assert.ok(SECTIONS.pages[page], `${key} names unknown page ${page}`);
  }
});

test('an advert that comes from a job position is changed in HR, not here', () => {
  const args = { head: { type: 'role', source: { positionId: 'p1' } }, version: null, input: { title: 'T', data: {} }, contentId: 'role--p1', versionId: 'v', isNewVersion: true, actor: { uid: 'a' }, at: 1 };
  assert.throws(() => plan.planSaveDraft(args), /Change it in HR/);
});

test('a person who comes from a staff profile is changed in HR, not here', () => {
  const args = { head: { type: 'person', source: { employeeId: 'e1' } }, version: null, input: { title: 'T', data: {} }, contentId: 'person--e1', versionId: 'v', isNewVersion: true, actor: { uid: 'a' }, at: 1 };
  assert.throws(() => plan.planSaveDraft(args), /Change it in HR/);
});

test('a package needs a costing reference, whole-number prices and something included', () => {
  const pack = { family: 'Marketing', summary: 'For growing firms.', priceUsd: '450', priceKes: '58500', unit: 'a month', costingRef: 'Rate card 4', items: ['Two platforms'] };
  assert.deepStrictEqual(contentProblems('package', 'Growth', pack), []);
  assert.deepStrictEqual(contentProblems('package', 'Growth', { ...pack, costingRef: '' }), ['costingRef is required.']);
  assert.strictEqual(contentProblems('package', 'Growth', { ...pack, priceKes: 'KES 58,500' }).length, 1);
  assert.strictEqual(contentProblems('package', 'Growth', { ...pack, items: [] }).length, 1);
});

test('nobody approves a package price they worked on, not even the named approver', () => {
  const data = { family: 'Marketing', summary: 'x', priceUsd: '450', unit: 'a month', costingRef: 'Rate card 4', items: ['x'] };
  const args = { head: pending({ type: 'package' }), version: submitted({ data }), versionId: 'v1', at: AT };
  assert.throws(() => planApprove({ ...args, actor: author, advertApproverUid: 'author' }), code('self_approval'));
  assert.strictEqual(planApprove({ ...args, actor: approver }).headPatch.published.versionNumber, 1);
});
