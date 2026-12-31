/** When a website enquiry goes, what is kept, and that the run is off until a period is chosen. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../../src/website/lib/websiteEnquiryRetentionPlan');
const { runEnquiryRetention } = require('../../src/website/websiteEnquiryRetention');

const now = new Date('2029-06-15T00:00:00Z');
const nowMs = now.getTime();
const enquiry = { name: 'Amara Client', email: 'amara@client.test', company: 'labyrinth', subsidiaryId: 'labyrinth', message: 'A film.', receivedAt: new Date('2027-01-10T09:00:00Z') };
const consenting = { ...enquiry, brief: { marketingConsent: { given: true, noticeVersion: 'v1' } } };
const decide = (over = {}) => plan.planEnquiryRetention({ enquiry, lead: { stage: 'PROSPECT' }, activities: [], months: 24, nowMs, ...over });

test('only a listed period counts; anything else means nothing is deleted', () => {
  assert.equal(plan.enquiryRetentionMonths({ enquiryRetentionMonths: 24 }), 24);
  for (const v of [undefined, null, 0, 1, '24', -6]) assert.equal(plan.enquiryRetentionMonths({ enquiryRetentionMonths: v }), null);
  assert.equal(plan.enquiryRetentionMonths(undefined), null);
});

test('an enquiry goes on the day its period ends, not before', () => {
  const at = (iso) => decide({ nowMs: Date.parse(iso) }).action;
  assert.equal(at('2029-01-10T08:59:59Z'), 'keep');
  assert.equal(at('2029-01-10T09:00:00Z'), 'delete');
});

test('a call, email or meeting restarts the period; our own notes and stage changes do not', () => {
  const performedAt = '2028-06-01T00:00:00Z';
  for (const kind of ['CALL', 'EMAIL', 'MEETING']) assert.equal(decide({ activities: [{ kind, performedAt }] }).action, 'keep', kind);
  for (const kind of ['NOTE', 'TASK', 'STAGE_CHANGE']) assert.equal(decide({ activities: [{ kind, performedAt }] }).action, 'delete', kind);
});

test('a contact dated in the future counts from the day it was logged', () => {
  const typo = (createdAt) => decide({ activities: [{ kind: 'CALL', performedAt: '2099-01-01T00:00:00Z', createdAt }] }).action;
  assert.equal(typo(new Date('2027-02-01T00:00:00Z')), 'delete');
  assert.equal(typo(new Date('2029-02-01T00:00:00Z')), 'keep');
});

test('an enquiry that became a deal is kept, even once lost or moved back', () => {
  for (const stage of ['QUALIFIED', 'PITCH', 'WON']) assert.equal(decide({ lead: { stage } }).why, 'deal', stage);
  assert.equal(decide({ lead: { stage: 'LOST', convertedClientId: 'c1' } }).why, 'deal');
  const move = (stageFrom, stageTo) => ({ kind: 'STAGE_CHANGE', stageFrom, stageTo, performedAt: '2027-02-01T00:00:00Z' });
  assert.equal(decide({ lead: { stage: 'LOST' }, activities: [move('PITCH', 'LOST')] }).why, 'deal');
  assert.equal(decide({ lead: { stage: 'PROSPECT' }, activities: [move('PROSPECT', 'QUALIFIED'), move('QUALIFIED', 'PROSPECT')] }).why, 'deal');
});

test('one turned down before it became a deal goes; a lead already gone does not save the enquiry', () => {
  assert.equal(decide({ lead: { stage: 'LOST' }, activities: [{ kind: 'STAGE_CHANGE', stageFrom: 'PROSPECT', stageTo: 'LOST', performedAt: '2027-02-01T00:00:00Z' }] }).action, 'delete');
  assert.equal(decide({ lead: null }).action, 'delete');
});

test('a date that cannot be read keeps the enquiry', () => {
  assert.equal(decide({ enquiry: { ...enquiry, receivedAt: 'soon' } }).why, 'no-date');
  assert.equal(decide({ activities: [{ kind: 'CALL', performedAt: 'yesterday' }] }).why, 'no-date');
});

test('someone who asked for our emails is reduced to an address once, with nothing they wrote', () => {
  assert.equal(decide({ enquiry: consenting }).action, 'reduce');
  assert.equal(decide({ enquiry: { ...consenting, email: '' } }).action, 'delete');
  const reduced = plan.planReducedEnquiry(consenting, { now });
  assert.deepEqual(Object.keys(reduced).sort(), ['company', 'email', 'marketingConsent', 'receivedAt', 'reducedAt', 'subsidiaryId']);
  assert.equal(decide({ enquiry: reduced }).why, 'address-only');
});

test('with no period chosen, enquiries are not even read', async () => {
  const db = { doc: () => ({ get: async () => ({ data: () => undefined }) }), collection: () => assert.fail('read an enquiry') };
  assert.equal((await runEnquiryRetention(db, { now })).deleted, 0);
});

test('settings that cannot be read stop the run', async () => {
  const db = { doc: () => ({ get: async () => { throw new Error('down'); } }), collection: () => assert.fail('read an enquiry') };
  await assert.rejects(runEnquiryRetention(db, { now }), /down/);
});
