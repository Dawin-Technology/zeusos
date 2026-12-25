const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ROLE_ASSIGNMENT_COLLECTION,
  eatToday,
  isAssignmentCurrent,
  loadCurrentRoleAssignments,
} = require('../../src/hr-central/lib/roleAssignments');
const stub = require('../assignment/_firestore-stub');

test('the collection is the one role-profiles.js writes', () => {
  const src = require('node:fs').readFileSync(require.resolve('../../src/hr-central/role-profiles.js'), 'utf8');
  assert.equal(ROLE_ASSIGNMENT_COLLECTION, 'role_assignment');
  assert.match(src, /db\.doc\(`role_assignment\//);
});

test('no server reader names the plural collection', () => {
  const { execSync } = require('node:child_process');
  const out = execSync("grep -rln \"'role_assignments'\" src || true", { cwd: require('node:path').join(__dirname, '..', '..') }).toString().trim();
  assert.equal(out, '');
});

test('eatToday is the East Africa date', () => {
  assert.equal(eatToday(new Date('2026-12-21T22:30:00Z')), '2026-12-22');
  assert.equal(eatToday(new Date('2026-12-21T20:59:00Z')), '2026-12-21');
});

test('current = active and inside the effective dates', () => {
  const today = '2026-12-21';
  assert.equal(isAssignmentCurrent({ status: 'active', effectiveFrom: '2026-01-01' }, today), true);
  assert.equal(isAssignmentCurrent({ status: 'active', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-21' }, today), true);
  assert.equal(isAssignmentCurrent({ status: 'active', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-20' }, today), false);
  assert.equal(isAssignmentCurrent({ status: 'active', effectiveFrom: '2027-01-01' }, today), false);
  assert.equal(isAssignmentCurrent({ status: 'ended', effectiveFrom: '2026-01-01' }, today), false);
  assert.equal(isAssignmentCurrent({ status: 'active' }, today), true);
});

test('loadCurrentRoleAssignments filters by profile and dates', async () => {
  const { db } = stub.makeFirestore();
  db._seed('role_assignment/a', { status: 'active', roleProfileId: 'rp-cfo', employeeId: 'e1', effectiveFrom: '2026-01-01' });
  db._seed('role_assignment/b', { status: 'active', roleProfileId: 'rp-cfo', employeeId: 'e2', effectiveFrom: '2026-01-01', effectiveTo: '2026-06-30' });
  db._seed('role_assignment/c', { status: 'active', roleProfileId: 'rp-ecd', employeeId: 'e3', effectiveFrom: '2026-01-01' });
  db._seed('role_assignment/d', { status: 'ended', roleProfileId: 'rp-cfo', employeeId: 'e4', effectiveFrom: '2026-01-01' });
  const now = new Date('2026-12-21T09:00:00Z');
  const cfo = await loadCurrentRoleAssignments(db, { roleProfileId: 'rp-cfo', now });
  assert.deepEqual(cfo.map((a) => a.employeeId), ['e1']);
  const all = await loadCurrentRoleAssignments(db, { now });
  assert.deepEqual(all.map((a) => a.employeeId).sort(), ['e1', 'e3']);
});
