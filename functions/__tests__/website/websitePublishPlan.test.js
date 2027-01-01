const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../../src/website/lib/websitePublishPlan');

const NOW = 10 * 60 * 60 * 1000;

test('nothing starts until publishing is switched on, and only a plain yes counts', () => {
  for (const launch of [undefined, null, {}, { publicSite: false }, { publicSite: 'true' }, { publicSite: 1 }]) assert.equal(plan.publishingIsOn(launch), false);
  assert.equal(plan.publishingIsOn({ publicSite: true }), true);
  for (const on of [false, undefined]) assert.deepEqual(plan.planRequest({ status: undefined, reason: 'r', nowMs: NOW, on }), { start: false, held: true, patch: null });
});

test('a request starts a build when none is running', () => {
  const out = plan.planRequest({ status: undefined, reason: 'r', nowMs: NOW, on: true });
  assert.equal(out.start, true);
  assert.equal(out.patch.state, 'running');
});

test('a request during a build asks for one more instead of a second build', () => {
  const out = plan.planRequest({ status: { state: 'running', startedAtMs: NOW - 1000 }, reason: 'r', nowMs: NOW, on: true });
  assert.equal(out.start, false);
  assert.equal(out.patch.rebuildRequested, true);
  assert.equal(out.patch.state, undefined);
});

test('a build that lost its finish event does not block publishing forever', () => {
  const out = plan.planRequest({ status: { state: 'running', startedAtMs: NOW - plan.STALE_BUILD_MS }, reason: 'r', nowMs: NOW, on: true });
  assert.equal(out.start, true);
});

test('only the publish trigger counts: other builds also reach this topic', () => {
  assert.equal(plan.isPublishBuild({ substitutions: { TRIGGER_NAME: plan.TRIGGER_NAME } }), true);
  assert.equal(plan.isPublishBuild({ substitutions: {} }), false);
  assert.equal(plan.isPublishBuild({}), false);
});

const running = { state: 'running', buildId: 'b1', startedAtMs: NOW - 1000 };

test('a progress event changes nothing', () => {
  assert.equal(plan.planBuildEvent({ status: running, build: { id: 'b1', status: 'WORKING' }, nowMs: NOW }), null);
});

test("an older build's finish does not close the one running now", () => {
  assert.equal(plan.planBuildEvent({ status: running, build: { id: 'old', status: 'SUCCESS' }, nowMs: NOW }), null);
});

test('success records the time; failure keeps the last good time and the reason', () => {
  const ok = plan.planBuildEvent({ status: running, build: { id: 'b1', status: 'SUCCESS' }, nowMs: NOW });
  assert.equal(ok.patch.state, 'idle');
  assert.equal(ok.patch.lastSuccessAtMs, NOW);
  const bad = plan.planBuildEvent({ status: running, build: { id: 'b1', status: 'FAILURE', statusDetail: 'Build step 3 failed', logUrl: 'u' }, nowMs: NOW });
  assert.equal(bad.patch.lastSuccessAtMs, undefined);
  assert.equal(bad.patch.lastResult.message, 'Build step 3 failed');
  assert.equal(bad.patch.lastResult.logUrl, 'u');
});

test('a change during a build runs one more after it, whichever way it ended', () => {
  for (const s of ['SUCCESS', 'FAILURE']) {
    const out = plan.planBuildEvent({ status: { ...running, rebuildRequested: true, rebuildReason: 'x' }, build: { id: 'b1', status: s }, nowMs: NOW });
    assert.equal(out.rebuild, 'x');
  }
  assert.equal(plan.planBuildEvent({ status: running, build: { id: 'b1', status: 'SUCCESS' }, nowMs: NOW }).rebuild, null);
});

test('a finish that beats the stored id still closes the build', () => {
  const out = plan.planBuildEvent({ status: { state: 'running', buildId: null }, build: { id: 'b1', status: 'SUCCESS' }, nowMs: NOW });
  assert.equal(out.patch.state, 'idle');
});

test('a build that could not start reports why and leaves nothing running', () => {
  const out = plan.planStartFailed({ message: 'trigger not found', nowMs: NOW });
  assert.equal(out.state, 'idle');
  assert.equal(out.lastResult.status, 'NOT_STARTED');
});

test('only a change of approved version rebuilds, including withdrawal', () => {
  const v = (id) => ({ published: { versionId: id }, pendingVersionId: 'p' });
  assert.equal(plan.publishedChanged(v('a'), v('a')), false);
  assert.equal(plan.publishedChanged(v('a'), v('b')), true);
  assert.equal(plan.publishedChanged(v('a'), { published: null }), true);
  assert.equal(plan.publishedChanged(undefined, { published: null }), false);
});

test('one preview at a time, and an id cannot carry anything into a build', () => {
  assert.ok(plan.planPreviewRequest({ status: { state: 'running', startedAtMs: NOW - 1000 }, contentId: 'c', versionId: 'v', nowMs: NOW }).refused);
  assert.ok(plan.planPreviewRequest({ status: undefined, contentId: 'c/../x', versionId: 'v', nowMs: NOW }).refused);
  assert.ok(plan.planPreviewRequest({ status: undefined, contentId: 'c', versionId: '$(id)', nowMs: NOW }).refused);
  const out = plan.planPreviewRequest({ status: undefined, contentId: 'c', versionId: 'v', nowMs: NOW });
  assert.equal(out.patch.state, 'running');
  assert.equal(out.patch.url, null);
});

test('a preview build is not a publish build', () => {
  const build = { substitutions: { TRIGGER_NAME: plan.PREVIEW_TRIGGER_NAME } };
  assert.equal(plan.isPreviewBuild(build), true);
  assert.equal(plan.isPublishBuild(build), false);
});
