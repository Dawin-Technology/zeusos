const test = require('node:test');
const assert = require('node:assert/strict');
const { planTimeEntryBrand, iwoIdOf } = require('../../src/assignment/lib/timeEntryBrandBackfill');

test('backfills an entry with no brand from its IWO', () => {
  assert.deepEqual(planTimeEntryBrand({ minutes: 30 }, { subsidiaryOrgId: 'labyrinth' }), {
    bucket: 'backfill',
    subsidiaryOrgId: 'labyrinth',
  });
  assert.equal(planTimeEntryBrand({ subsidiaryOrgId: '  ' }, { subsidiaryOrgId: 'labyrinth' }).bucket, 'backfill');
});

test('leaves an entry that already names its IWO brand', () => {
  assert.equal(planTimeEntryBrand({ subsidiaryOrgId: 'zeus-digital' }, { subsidiaryOrgId: 'zeus-digital' }).bucket, 'ok');
});

test('never rewrites an entry whose brand differs from its IWO', () => {
  const plan = planTimeEntryBrand({ subsidiaryOrgId: 'odd-gorilla' }, { subsidiaryOrgId: 'zeus-digital' });
  assert.equal(plan.bucket, 'drift');
  assert.equal(plan.subsidiaryOrgId, null);
});

test('orphans an entry whose IWO is missing or names no brand', () => {
  assert.equal(planTimeEntryBrand({}, null).bucket, 'orphan');
  assert.equal(planTimeEntryBrand({}, {}).bucket, 'orphan');
});

test('reads the IWO id from the path, else the field', () => {
  assert.equal(iwoIdOf('internal_work_orders/iwo_7/time_entries/te_1', { iwoId: 'other' }), 'iwo_7');
  assert.equal(iwoIdOf('elsewhere/te_1', { iwoId: 'iwo_9' }), 'iwo_9');
  assert.equal(iwoIdOf('elsewhere/te_1', {}), null);
});
