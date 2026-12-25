/**
 * Employee lifecycle: the pure planners and the callable around them.
 *   cd functions && node --test __tests__/hr-central/employeeLifecycle.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { makeFirestore } = require('../assignment/_firestore-stub');
const plan = require('../../src/hr-central/lib/employeeLifecyclePlan');
const { runEmployeeLifecycleAction } = require('../../src/hr-central/employee-lifecycle');

const D = (iso) => new Date(`${iso}T00:00:00.000Z`);
const CTX = { now: D('2026-12-10'), performedBy: 'hr-1' };
const REASON = 'Agreed with the managing director';

function employee(over = {}) {
  return {
    id: 'emp-1',
    employeeNumber: 'ZG-0001',
    subsidiaryId: 'zeus-digital',
    employmentStatus: 'active',
    employmentType: 'permanent',
    employmentDates: { joiningDate: D('2024-03-01') },
    position: { title: 'Designer', departmentId: 'creative', reportingTo: 'mgr-old' },
    systemAccess: { userId: 'u-1', isActive: true },
    customFields: { basicSalary: 2000000, housingAllowance: 300000, transportAllowance: 100000 },
    ...over,
  };
}

function refused(fn, code) {
  assert.throws(fn, (err) => err instanceof plan.LifecycleRefusal && err.code === code);
}

// ── status change ───────────────────────────────────────────────

test('ending employment closes the open stint and switches the login off', () => {
  const r = plan.planStatusChange(employee(), {
    newStatus: 'resigned', effectiveDate: '2026-11-30T00:00:00.000Z', lastWorkingDate: '2026-11-20T00:00:00.000Z',
    reason: REASON, terminationReason: 'resignation', notes: 'Left on good terms',
  }, CTX);
  assert.equal(r.updates.employmentStatus, 'resigned');
  assert.equal(r.updates.systemAccess.isActive, false);
  assert.equal(r.updates.employmentPeriods.length, 1);
  const [period] = r.updates.employmentPeriods;
  assert.equal(period.id, 'period-1');
  assert.deepEqual(period.startDate, D('2024-03-01'));
  assert.deepEqual(period.endDate, D('2026-11-20'));
  assert.deepEqual(period.exitDate, D('2026-11-30'));
  assert.equal(period.endStatus, 'resigned');
  assert.equal(period.endReason, 'resignation');
  assert.equal(r.event.eventType, 'EmployeeStatusChanged');
  assert.equal(r.event.payload.left, true);
});

test('ending employment needs a reason for leaving and a last day on or before the exit', () => {
  const base = { newStatus: 'terminated', effectiveDate: '2026-11-30T00:00:00.000Z', reason: REASON };
  refused(() => plan.planStatusChange(employee(), base, CTX), 'invalid');
  refused(() => plan.planStatusChange(employee(), { ...base, terminationReason: 'dismissal', lastWorkingDate: '2026-12-05T00:00:00.000Z' }, CTX), 'invalid');
});

test('a leaver cannot be walked back through a status change', () => {
  refused(() => plan.planStatusChange(employee({ employmentStatus: 'terminated' }), {
    newStatus: 'active', effectiveDate: '2026-12-01T00:00:00.000Z', reason: REASON,
  }, CTX), 'wrong_state');
});

test('confirming probation makes the person permanent and stamps the date', () => {
  const r = plan.planStatusChange(employee({ employmentStatus: 'probation', employmentType: 'probation' }), {
    newStatus: 'active', effectiveDate: '2026-12-01T00:00:00.000Z', reason: REASON,
  }, CTX);
  assert.equal(r.updates.employmentType, 'permanent');
  assert.deepEqual(r.updates.employmentDates.confirmationDate, D('2026-12-01'));
  assert.deepEqual(r.updates.employmentDates.joiningDate, D('2024-03-01'));
  assert.equal(r.updates.employmentPeriods, undefined);
});

test('notice period sets the exit date from the employment type when no days are given', () => {
  const r = plan.planStatusChange(employee(), { newStatus: 'notice_period', effectiveDate: '2026-12-01T00:00:00.000Z', reason: REASON }, CTX);
  assert.deepEqual(r.updates.employmentDates.exitDate, D('2026-12-31'));
});

test('a short reason is refused', () => {
  refused(() => plan.planStatusChange(employee(), { newStatus: 'suspended', effectiveDate: '2026-12-01T00:00:00.000Z', reason: 'no' }, CTX), 'invalid');
});

test('the transition table matches the client constants', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../../../src/modules/hr-central/config/employee.constants.ts'), 'utf8');
  const block = source.slice(source.indexOf('export const VALID_STATUS_TRANSITIONS'));
  for (const [from, to] of Object.entries(plan.VALID_STATUS_TRANSITIONS)) {
    const line = new RegExp(`\\b${from}: \\[([^\\]]*)\\]`).exec(block);
    assert.ok(line, `client table has no row for ${from}`);
    const clientTo = line[1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
    assert.deepEqual(clientTo, to, `row ${from}`);
  }
});

// ── reinstatement ───────────────────────────────────────────────

const leaver = (over = {}) => employee({
  employmentStatus: 'terminated',
  terminationReason: 'redundancy',
  terminationNotes: 'Role removed',
  systemAccess: { userId: 'u-1', isActive: false },
  employmentDates: { joiningDate: D('2024-03-01'), exitDate: D('2026-06-30'), lastWorkingDate: D('2026-06-15') },
  ...over,
});

test('reinstating opens a new stint and leaves the ended one intact', () => {
  const r = plan.planReinstatement(leaver(), {
    reinstatementDate: '2026-12-01T00:00:00.000Z', newStatus: 'probation', serviceContinuity: 'break_in_service', reason: REASON,
  }, CTX);
  const [first, second] = r.updates.employmentPeriods;
  assert.deepEqual(first.endDate, D('2026-06-15'));
  assert.deepEqual(first.exitDate, D('2026-06-30'));
  assert.equal(first.endStatus, 'terminated');
  assert.equal(first.endReason, 'redundancy');
  assert.equal(second.id, 'period-2');
  assert.deepEqual(second.startDate, D('2026-12-01'));
  assert.equal(second.reinstatement.reinstatedBy, 'hr-1');
  assert.equal(second.reinstatement.previousStatus, 'terminated');
  // A break in service restarts tenure; the exit dates leave the live record.
  assert.deepEqual(r.updates.employmentDates.joiningDate, D('2026-12-01'));
  assert.deepEqual(r.updates.employmentDates.probationStartDate, D('2026-12-01'));
  assert.equal('exitDate' in r.updates.employmentDates, false);
  assert.equal('lastWorkingDate' in r.updates.employmentDates, false);
  assert.deepEqual(r.clearFields, ['terminationReason', 'terminationNotes']);
  assert.equal(r.updates.systemAccess, undefined, 'the login stays off unless asked');
});

test('continuous service keeps the first joining date and can restore the login and reset pay', () => {
  const r = plan.planReinstatement(leaver(), {
    reinstatementDate: '2026-12-01T00:00:00.000Z', newStatus: 'active', serviceContinuity: 'continuous', reason: REASON,
    restoreSystemAccess: true, basicSalary: 2500000,
  }, CTX);
  assert.deepEqual(r.updates.employmentDates.joiningDate, D('2024-03-01'));
  assert.equal(r.updates.systemAccess.isActive, true);
  assert.equal(r.updates.customFields, undefined, 'pay never goes back on the readable record');
  assert.equal(r.pay.basicSalary, 2500000);
  assert.equal(r.pay.grossSalary, 2900000);
  assert.ok(r.clearFields.includes('customFields.basicSalary'), 'legacy pay is stripped in the same write');
  assert.equal(r.audits.length, 2);
  assert.equal(r.audits[1].field, 'customFields.basicSalary');
  assert.equal(JSON.stringify(r.event.payload).includes('2500000'), false, 'pay never rides the outbox');
});

test('reinstatement is refused for current staff and for a return on or before the last day', () => {
  const input = { reinstatementDate: '2026-12-01T00:00:00.000Z', newStatus: 'active', serviceContinuity: 'continuous', reason: REASON };
  refused(() => plan.planReinstatement(employee(), input, CTX), 'wrong_state');
  refused(() => plan.planReinstatement(leaver(), { ...input, reinstatementDate: '2026-06-15T00:00:00.000Z' }, CTX), 'invalid');
});

test('leaving a second time adds a third stint boundary, never rewrites the first', () => {
  const back = plan.planReinstatement(leaver(), {
    reinstatementDate: '2026-12-01T00:00:00.000Z', newStatus: 'active', serviceContinuity: 'continuous', reason: REASON,
  }, CTX);
  const again = plan.planStatusChange(employee({ ...back.updates }), {
    newStatus: 'resigned', effectiveDate: '2027-02-28T00:00:00.000Z', reason: REASON, terminationReason: 'resignation',
  }, CTX);
  const periods = again.updates.employmentPeriods;
  assert.equal(periods.length, 2);
  assert.deepEqual(periods[0].endDate, D('2026-06-15'));
  assert.deepEqual(periods[1].endDate, D('2027-02-28'));
});

// ── transfer ────────────────────────────────────────────────────

test('a promotion with a pay change moves gross with basic and audits pay on its own', () => {
  const r = plan.planTransfer(employee(), {
    transferType: 'promotion', effectiveDate: '2027-01-01T00:00:00.000Z', reason: REASON,
    newTitle: 'Senior Designer', newReportingTo: 'mgr-new', newSubsidiaryId: 'labyrinth',
    salaryChange: { newBaseSalary: 2600000, changeReason: 'Promotion to senior grade' },
  }, CTX);
  assert.equal(r.updates.position.title, 'Senior Designer');
  assert.equal(r.updates.subsidiaryId, 'labyrinth');
  assert.equal(r.updates.customFields, undefined);
  assert.equal(r.pay.grossSalary, 3000000);
  assert.deepEqual(r.updates.employmentDates.lastPromotionDate, D('2027-01-01'));
  assert.deepEqual(r.updates.employmentDates.lastSalaryReviewDate, D('2027-01-01'));
  assert.deepEqual(r.managerDeltas, [{ employeeId: 'mgr-old', delta: -1 }, { employeeId: 'mgr-new', delta: 1 }]);
  assert.equal(r.audits[1].oldValue, 2000000);
  assert.equal(r.event.payload.payChanged, true);
});

test('a pay change starts from the pay record when there is one, not from the employee record', () => {
  const payRecord = { basicSalary: 3000000, housingAllowance: 500000, currency: 'UGX' };
  const r = plan.planTransfer(employee({ customFields: {} }), {
    transferType: 'promotion', effectiveDate: '2027-01-01T00:00:00.000Z', reason: REASON,
    salaryChange: { newBaseSalary: 3200000, changeReason: 'Annual pay review agreed' },
  }, { ...CTX, payRecord });
  assert.equal(r.audits[1].oldValue, 3000000);
  assert.equal(r.pay.grossSalary, 3700000);
  assert.deepEqual(r.clearFields, []);
});

test('a transfer without a pay change writes no pay record', () => {
  const r = plan.planTransfer(employee(), {
    transferType: 'lateral_move', effectiveDate: '2027-01-01T00:00:00.000Z', reason: REASON, newTitle: 'Art Director',
  }, CTX);
  assert.equal(r.pay, null);
  assert.deepEqual(r.clearFields, []);
});

test('a transfer must change something, name a real company, and not target a leaver', () => {
  const base = { transferType: 'lateral_move', effectiveDate: '2027-01-01T00:00:00.000Z', reason: REASON };
  refused(() => plan.planTransfer(employee(), base, CTX), 'invalid');
  refused(() => plan.planTransfer(employee(), { ...base, newSubsidiaryId: 'finishes' }, CTX), 'invalid');
  refused(() => plan.planTransfer(employee(), { ...base, newReportingTo: 'emp-1' }, CTX), 'invalid');
  refused(() => plan.planTransfer(leaver(), { ...base, newTitle: 'Art Director' }, CTX), 'wrong_state');
});

// ── final settlement ────────────────────────────────────────────

const settled = () => employee({
  employmentStatus: 'resigned',
  employmentPeriods: [{ id: 'period-1', startDate: D('2024-03-01'), endDate: D('2026-11-20'), exitDate: D('2026-11-30'), endStatus: 'resigned' }],
});

test('a settlement keeps "not decided" apart from zero days and defaults to full recovery', () => {
  const undecided = plan.planFinalSettlement(settled(), {}, CTX).updates.employmentPeriods[0].finalSettlement;
  assert.equal('leaveDaysToEncash' in undecided, false);
  assert.equal(undecided.recoverBalancesInFull, true);
  const zero = plan.planFinalSettlement(settled(), { leaveDaysToEncash: 0, recoverBalancesInFull: false }, CTX).updates.employmentPeriods[0].finalSettlement;
  assert.equal(zero.leaveDaysToEncash, 0);
  assert.equal(zero.recoverBalancesInFull, false);
  assert.equal(zero.enteredBy, 'hr-1');
});

test('a settlement needs an exit', () => {
  refused(() => plan.planFinalSettlement(employee(), {}, CTX), 'wrong_state');
  refused(() => plan.planFinalSettlement(employee({ employmentPeriods: [{ id: 'period-1', startDate: D('2024-03-01') }] }), {}, CTX), 'wrong_state');
  refused(() => plan.planFinalSettlement(settled(), { periodId: 'period-9' }, CTX), 'not_found');
  refused(() => plan.planFinalSettlement(settled(), { leaveDaysToEncash: -1 }, CTX), 'invalid');
});

// ── the callable ────────────────────────────────────────────────

function harness() {
  const { db, FieldValue } = makeFirestore();
  const events = [];
  const fieldValue = { increment: (n) => FieldValue.increment(n), delete: () => undefined };
  const run = (data, assertAuth = async (auth) => ({ uid: auth.uid })) => runEmployeeLifecycleAction({
    db, auth: { uid: 'hr-1' }, data, fieldValue, now: () => D('2026-12-10'), assertAuth,
    appendEvent: (event) => { events.push(event); return { id: 'evt' }; },
  });
  return { db, events, run };
}

test('callable: a transfer writes the employee, both managers, the audit trail and one event together', async () => {
  const { db, events, run } = harness();
  const { id: _id, ...stored } = employee();
  db._seed('employees/emp-1', stored);
  db._seed('employees/mgr-old', { position: { directReports: 3 } });
  db._seed('employees/mgr-new', { position: { directReports: 0 } });
  const out = await run({
    action: 'transfer', employeeId: 'emp-1', transferType: 'promotion', effectiveDate: '2027-01-01T00:00:00.000Z', reason: REASON,
    newTitle: 'Senior Designer', newReportingTo: 'mgr-new', salaryChange: { newBaseSalary: 2600000, changeReason: 'Promotion to senior grade' },
  });
  assert.equal(out.action, 'transfer');
  const dump = db._dump();
  assert.equal(dump['employees/emp-1'].position.title, 'Senior Designer');
  assert.equal(dump['employees/emp-1'].updatedBy, 'hr-1');
  // The stub keeps a dotted field path as a flat key; what matters is the increment each manager got.
  assert.equal(dump['employees/mgr-old']['position.directReports'], -1);
  assert.equal(dump['employees/mgr-new']['position.directReports'], 1);
  const audits = Object.keys(dump).filter((k) => k.startsWith('employees/emp-1/audit/'));
  assert.equal(audits.length, 2);
  assert.equal(dump[audits[0]].changedBy, 'hr-1');
  assert.equal(events.length, 1);
  assert.equal(events[0].eventType, 'EmployeeTransferred');
  assert.equal(events[0].aggregateType, 'Employee');
  assert.equal(events[0].payload.employeeNumber, 'ZG-0001');
  assert.equal(dump['employee_pay/emp-1'].basicSalary, 2600000);
  assert.equal(dump['employee_pay/emp-1'].grossSalary, 3000000);
  assert.equal(dump['employee_pay/emp-1'].updatedBy, 'hr-1');
  assert.equal(JSON.stringify(events[0].payload).includes('2600000'), false, 'pay never rides the outbox');
});

test('callable: refuses before reading when the caller is not HR, and writes nothing on a refusal', async () => {
  const { db, events, run } = harness();
  const { id: _id, ...stored } = employee();
  db._seed('employees/emp-1', stored);
  const denied = async () => { const e = new Error('denied'); e.code = 'permission-denied'; throw e; };
  await assert.rejects(run({ action: 'changeStatus', employeeId: 'emp-1' }, denied), /denied/);
  await assert.rejects(run({ action: 'changeStatus', employeeId: 'emp-1', newStatus: 'retired', effectiveDate: '2026-12-01T00:00:00.000Z', reason: REASON }), (err) => err.code === 'invalid-argument');
  await assert.rejects(run({ action: 'reinstate', employeeId: 'emp-1', reinstatementDate: '2026-12-01T00:00:00.000Z', newStatus: 'active', serviceContinuity: 'continuous', reason: REASON }), (err) => err.code === 'failed-precondition');
  await assert.rejects(run({ action: 'changeStatus', employeeId: 'nobody', newStatus: 'suspended', effectiveDate: '2026-12-01T00:00:00.000Z', reason: REASON }), (err) => err.code === 'not-found');
  await assert.rejects(run({ action: 'constructor', employeeId: 'emp-1' }), (err) => err.code === 'invalid-argument');
  assert.equal(db._dump()['employees/emp-1'].employmentStatus, 'active');
  assert.equal(events.length, 0);
});

test('callable: an unknown new manager refuses the whole transfer', async () => {
  const { db, events, run } = harness();
  const { id: _id, ...stored } = employee({ position: { title: 'Designer', departmentId: 'creative' } });
  db._seed('employees/emp-1', stored);
  await assert.rejects(run({ action: 'transfer', employeeId: 'emp-1', transferType: 'lateral_move', effectiveDate: '2027-01-01T00:00:00.000Z', reason: REASON, newReportingTo: 'ghost' }), (err) => err.code === 'invalid-argument');
  assert.equal(events.length, 0);
});

test('the real outbox accepts every lifecycle event type', () => {
  const { appendDomainEvent } = require('../../src/platform/outbox');
  for (const eventType of ['EmployeeStatusChanged', 'EmployeeReinstated', 'EmployeeTransferred', 'EmployeeFinalSettlementRecorded']) {
    const writes = [];
    const fakeDb = { collection: () => ({ doc: (id) => ({ id }) }) };
    appendDomainEvent({ tx: { set: (ref, data) => writes.push(data) }, db: fakeDb, eventType, aggregateType: 'Employee', aggregateId: 'emp-1', payload: {} });
    assert.equal(writes[0].eventType, eventType);
  }
});
