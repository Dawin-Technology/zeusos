/**
 * Payroll to finance: payee payment methods, the batch hand-off, consultant
 * fees and remittances.
 *   cd functions && node --test __tests__/hr-central/payrollFinance.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { makeFirestore } = require('../assignment/_firestore-stub');
const methods = require('../../src/hr-central/lib/payeeMethodPolicy');
const plan = require('../../src/hr-central/lib/payrollFinancePlan');
const { runPayeePaymentMethodAction, runPayrollFinanceAction } = require('../../src/hr-central/payroll-finance');
const { DOMAIN_EVENT_TYPES } = require('../../src/platform/outbox');

const NOW = new Date('2026-12-12T09:00:00.000Z');
const CTX = { uid: 'hr-1', name: 'HR One', now: NOW };
const refusedWith = (fn, Cls, code) => assert.throws(fn, (err) => err instanceof Cls && err.code === code);

function harness() {
  const { db, FieldValue } = makeFirestore();
  const events = [];
  const base = (uid) => ({
    db,
    auth: { uid, token: { name: `Person ${uid}` } },
    now: () => NOW,
    fieldValue: FieldValue,
    assertAuth: async (auth) => ({ uid: auth.uid, name: auth.token.name }),
    appendEvent: (e) => { events.push(e); return { id: `evt-${events.length}` }; },
  });
  return {
    db,
    events,
    method: (uid, data) => runPayeePaymentMethodAction({ ...base(uid), data }),
    finance: (uid, data) => runPayrollFinanceAction({ ...base(uid), data }),
  };
}

const MOMO = { action: 'add', employeeId: 'emp-1', channel: 'mobile_money', momo: { msisdn: '0772 123 456', network: 'mtn' } };
const BANK = { action: 'add', employeeId: 'emp-1', channel: 'bank', bank: { bankName: 'Stanbic', accountNumber: '9030 0012 3456', accountName: 'A Person' } };

// ── policy ──────────────────────────────────────────────────────

test('a number typed two ways is the same wallet', () => {
  const a = methods.normalizeMethodInput(MOMO);
  const b = methods.normalizeMethodInput({ ...MOMO, momo: { msisdn: '+256772123456', network: 'MTN Uganda' } });
  assert.equal(a.momo.msisdnKey, '772123456');
  assert.equal(methods.methodDocId(a), methods.methodDocId(b));
  assert.equal(a.momo.network, 'MTN');
  assert.equal(a.label, 'MTN ••3456');
});

test('a method needs a person, a channel and real coordinates', () => {
  const R = methods.MethodRefusal;
  refusedWith(() => methods.normalizeMethodInput({ ...MOMO, employeeId: '' }), R, 'invalid');
  refusedWith(() => methods.normalizeMethodInput({ ...MOMO, channel: 'cash' }), R, 'invalid');
  refusedWith(() => methods.normalizeMethodInput({ ...MOMO, momo: { msisdn: '123', network: 'MTN' } }), R, 'invalid');
  refusedWith(() => methods.normalizeMethodInput({ ...MOMO, momo: { msisdn: '0772123456', network: 'Other' } }), R, 'invalid');
  refusedWith(() => methods.normalizeMethodInput({ ...BANK, bank: { bankName: '', accountNumber: '12345' } }), R, 'invalid');
});

test('the person who added a method cannot verify it', () => {
  const pending = { status: 'pending', addedBy: 'hr-1', employeeId: 'emp-1' };
  const ok = { method: 'document', evidence: 'Bank letter seen' };
  refusedWith(() => methods.planVerify(pending, ok, CTX), methods.MethodRefusal, 'wrong_state');
  const r = methods.planVerify(pending, ok, { ...CTX, uid: 'fin-1' });
  assert.equal(r.updates.status, 'verified');
  assert.equal(r.updates.verifiedBy, 'fin-1');
  refusedWith(() => methods.planVerify(pending, { method: 'guess', evidence: 'Bank letter seen' }, { ...CTX, uid: 'fin-1' }), methods.MethodRefusal, 'invalid');
  refusedWith(() => methods.planVerify(pending, { method: 'callback', evidence: '' }, { ...CTX, uid: 'fin-1' }), methods.MethodRefusal, 'invalid');
  // Reopened by someone: that person is the maker now.
  refusedWith(() => methods.planVerify({ ...pending, reopenedBy: 'fin-1' }, ok, { ...CTX, uid: 'fin-1' }), methods.MethodRefusal, 'wrong_state');
});

test('retiring needs a reason and only a verified method can be the default', () => {
  refusedWith(() => methods.planRetire({ status: 'verified' }, { reason: 'x' }, CTX), methods.MethodRefusal, 'invalid');
  assert.equal(methods.planRetire({ status: 'verified' }, { reason: 'Account closed' }, CTX).updates.status, 'retired');
  refusedWith(() => methods.planSetDefault({ status: 'pending' }), methods.MethodRefusal, 'wrong_state');
});

// ── payment method callable ─────────────────────────────────────

test('add, verify by a second person, make default, retire', async () => {
  const h = harness();
  h.db._seed('employees/emp-1', { firstName: 'Ada', lastName: 'Okello' });
  const added = await h.method('hr-1', MOMO);
  assert.equal(added.outcome, 'created');
  const stored = (await h.db.collection('payeePaymentMethods').doc(added.methodId).get()).data();
  assert.equal(stored.status, 'pending');
  assert.equal(stored.addedBy, 'hr-1');
  assert.equal(stored.payeeName, 'Ada Okello');

  await assert.rejects(h.method('hr-1', MOMO), (e) => e.code === 'failed-precondition');
  await assert.rejects(
    h.method('hr-1', { action: 'verify', methodId: added.methodId, method: 'callback', evidence: 'Confirmed by call' }),
    (e) => e.code === 'failed-precondition',
  );
  const verified = await h.method('fin-1', { action: 'verify', methodId: added.methodId, method: 'callback', evidence: 'Confirmed by call', makeDefault: true });
  assert.equal(verified.status, 'verified');
  assert.equal(verified.isDefault, true);

  // A second verified method takes the default from the first.
  const second = await h.method('hr-1', BANK);
  await h.method('fin-1', { action: 'verify', methodId: second.methodId, method: 'document', evidence: 'Bank letter seen' });
  await h.method('fin-1', { action: 'setDefault', methodId: second.methodId });
  const first = (await h.db.collection('payeePaymentMethods').doc(added.methodId).get()).data();
  const next = (await h.db.collection('payeePaymentMethods').doc(second.methodId).get()).data();
  assert.equal(first.isDefault, false);
  assert.equal(next.isDefault, true);

  await h.method('fin-1', { action: 'retire', methodId: second.methodId, reason: 'Account closed' });
  const retired = (await h.db.collection('payeePaymentMethods').doc(second.methodId).get()).data();
  assert.equal(retired.status, 'retired');
  assert.equal(retired.isDefault, false);
  // Adding it again reopens it, pending.
  assert.equal((await h.method('hr-2', BANK)).outcome, 'reopened');

  assert.ok(h.events.every((e) => e.eventType === 'PayeePaymentMethodChanged' && e.aggregateType === 'Employee'));
  assert.ok(h.events.every((e) => !JSON.stringify(e.payload).includes('772123456') && !JSON.stringify(e.payload).includes('9030')));
});

test('a method for someone who is not on the register is refused', async () => {
  const h = harness();
  await assert.rejects(h.method('hr-1', MOMO), (e) => e.code === 'not-found');
});

// ── batch hand-off ──────────────────────────────────────────────

const BATCH = { subsidiaryId: 'zeus-digital', year: 2026, month: 11, status: 'approved', payrollIds: ['p1', 'p2', 'p3', 'p4'], version: 3, statusHistory: [] };
const slip = (over) => ({ subsidiaryId: 'zeus-digital', employeeId: 'emp-1', employeeName: 'Ada Okello', employeeNumber: 'ZG-0001', netPay: 1500000, paymentMethod: 'mobile_money', mobileMoneyDetails: { provider: 'mtn', phoneNumber: '0772123456' }, ...over });

test('only an approved batch goes to finance', () => {
  refusedWith(() => plan.assertBatchQueueable(null), plan.FinanceRefusal, 'not_found');
  refusedWith(() => plan.assertBatchQueueable({ ...BATCH, status: 'draft' }), plan.FinanceRefusal, 'wrong_state');
  plan.assertBatchQueueable(BATCH);
});

test('a payslip becomes one pending payable for its net pay', () => {
  const batch = { ...BATCH, id: 'b1' };
  const r = plan.planSalaryPayable({ ...slip(), id: 'p1' }, batch, null, CTX);
  assert.equal(r.queue, true);
  assert.equal(r.id, 'salary-p1');
  assert.equal(r.doc.amount, 1500000);
  assert.equal(r.doc.status, 'pending');
  assert.equal(r.doc.sourceType, 'salary');
  assert.equal(r.doc.companyId, 'zeus-digital');
  assert.equal(r.doc.payment.destinationVerified, false);
  assert.equal(r.doc.payment.destination.momoNetwork, 'MTN');

  const method = { id: 'm1', status: 'verified', channel: 'mobile_money', momo: { msisdn: '256700000001', network: 'Airtel' } };
  const v = plan.planSalaryPayable({ ...slip(), id: 'p1' }, batch, method, CTX);
  assert.equal(v.doc.payment.paymentMethodId, 'm1');
  assert.equal(v.doc.payment.destinationVerified, true);
  assert.equal(v.doc.payment.destination.momoNumber, '256700000001');
  // A default on another channel is not used for this payslip.
  const other = plan.planSalaryPayable({ ...slip({ paymentMethod: 'bank_transfer' }), id: 'p1' }, batch, method, CTX);
  assert.equal(other.doc.payment.destinationVerified, false);

  assert.equal(plan.planSalaryPayable({ ...slip({ netPay: 0 }), id: 'p1' }, batch, null, CTX).code, 'zero_net');
  assert.equal(plan.planSalaryPayable({ ...slip({ subsidiaryId: 'labyrinth' }), id: 'p1' }, batch, null, CTX).code, 'not_host');
  assert.equal(plan.planSalaryPayable({ ...slip({ expenditureQueueId: 'x' }), id: 'p1' }, batch, null, CTX).code, 'already_queued');
});

test('sending a batch twice raises each payable once', async () => {
  const h = harness();
  h.db._seed('payrollBatches/b1', BATCH);
  h.db._seed('payroll/p1', slip());
  h.db._seed('payroll/p2', slip({ employeeId: 'emp-2', netPay: 0 }));
  h.db._seed('payroll/p3', slip({ employeeId: 'emp-3', subsidiaryId: 'labyrinth' }));
  h.db._seed('payroll/p4', slip({ employeeId: 'emp-4', netPay: 900000 }));
  h.db._seed('payeePaymentMethods/m4', { employeeId: 'emp-4', status: 'verified', isDefault: true, channel: 'mobile_money', momo: { msisdn: '256700000004', network: 'Airtel' } });

  const first = await h.finance('hr-1', { action: 'queueDisbursements', batchId: 'b1' });
  assert.deepEqual(first.queuedIds.sort(), ['salary-p1', 'salary-p4']);
  assert.equal(first.counts.zero_net, 1);
  assert.equal(first.counts.not_host, 1);
  assert.equal(first.counts.unverified, 1);
  const batch = (await h.db.collection('payrollBatches').doc('b1').get()).data();
  assert.equal(batch.status, 'processing_payment');
  assert.equal(batch.version, 4);
  assert.deepEqual(batch.expenditureQueueIds.sort(), ['salary-p1', 'salary-p4']);
  const item = (await h.db.collection('companies/zeus-digital/expenditure_queue').doc('salary-p4').get()).data();
  assert.equal(item.payment.paymentMethodId, 'm4');
  assert.equal(item.createdBy, 'hr-1');
  assert.equal((await h.db.collection('payroll').doc('p1').get()).data().expenditureQueueId, 'salary-p1');

  const second = await h.finance('hr-2', { action: 'queueDisbursements', batchId: 'b1' });
  assert.deepEqual(second.queuedIds, []);
  assert.equal(second.counts.already_queued, 2);
  const queue = await h.db.collection('companies/zeus-digital/expenditure_queue').get();
  assert.equal(queue.size, 2);

  const queued = h.events.filter((e) => e.eventType === 'PayrollDisbursementQueued');
  assert.equal(queued.length, 2);
  assert.equal(queued[0].payload.queued, 2);
  assert.ok(!('amount' in queued[0].payload));
});

test('a draft batch is refused and an unknown action is invalid', async () => {
  const h = harness();
  h.db._seed('payrollBatches/b1', { ...BATCH, status: 'calculated' });
  await assert.rejects(h.finance('hr-1', { action: 'queueDisbursements', batchId: 'b1' }), (e) => e.code === 'failed-precondition');
  await assert.rejects(h.finance('hr-1', { action: 'queueDisbursements', batchId: 'nope' }), (e) => e.code === 'not-found');
  await assert.rejects(h.finance('hr-1', { action: 'payEveryone' }), (e) => e.code === 'invalid-argument');
});

// ── consultant fees ─────────────────────────────────────────────

const consultant = (over = {}) => ({
  id: 'c1', firstName: 'Bo', lastName: 'Kato', employmentType: 'consultant', employmentStatus: 'active',
  subsidiaryId: 'labyrinth', employmentDates: { joiningDate: new Date('2026-01-10') }, customFields: { basicSalary: 2000000 }, ...over,
});

test('a consultant fee is a payable with 6% withheld, never a payslip', () => {
  const r = plan.planConsultantFee(consultant(), 2026, 11, CTX);
  assert.equal(r.mint, true);
  assert.equal(r.id, 'consultant-fee-c1-2026-11');
  assert.equal(r.doc.amount, 2000000);
  assert.deepEqual(r.doc.payment.withholding, { ratePercent: 6, amount: 120000 });
  assert.equal(r.doc.payment.netAmount, 1880000);
  assert.equal(r.doc.status, 'pending');
  assert.equal(r.doc.companyId, 'labyrinth');
});

test('who gets no consultant fee', () => {
  const code = (e, y = 2026, m = 11) => plan.planConsultantFee(e, y, m, CTX).code;
  assert.equal(code(consultant({ employmentType: 'permanent' })), 'not_a_consultant');
  assert.equal(code(consultant({ employmentStatus: 'terminated' })), 'not_current');
  assert.equal(code(consultant({ customFields: {} })), 'no_fee');
  assert.equal(code(consultant({ subsidiaryId: '' })), 'no_company');
  assert.equal(code(consultant({ customFields: { basicSalary: 500, currency: 'USD' } })), 'other_currency');
  assert.equal(code(consultant(), 2025, 12), 'not_yet_engaged');
  assert.equal(code(consultant({ employmentDates: { joiningDate: new Date('2026-01-10'), lastWorkingDate: new Date('2026-06-30') } })), 'engagement_ended');
});

test('the consultant fee comes from the pay record when there is one', () => {
  const r = plan.planConsultantFee(consultant({ customFields: {} }), 2026, 11, { ...CTX, payRecord: { basicSalary: 1500000, currency: 'UGX' } });
  assert.equal(r.mint, true);
  assert.equal(r.doc.amount, 1500000);
});

test('raising fees reads the pay record', async () => {
  const h = harness();
  const { id: _c, ...c1 } = consultant({ customFields: {} });
  h.db._seed('employees/c1', c1);
  h.db._seed('employee_pay/c1', { basicSalary: 1800000, currency: 'UGX' });
  const out = await h.finance('hr-1', { action: 'generateConsultantFees', year: 2026, month: 11 });
  assert.equal(out.created.length, 1);
  const item = (await h.db.collection('companies/labyrinth/expenditure_queue').doc('consultant-fee-c1-2026-11').get()).data();
  assert.equal(item.amount, 1800000);
});

test('raising fees for a month is safe to repeat', async () => {
  const h = harness();
  const { id: _c, ...c1 } = consultant();
  h.db._seed('employees/c1', c1);
  h.db._seed('employees/c2', { ...c1, customFields: {} });
  h.db._seed('employees/e9', { ...c1, employmentType: 'permanent' });
  h.db._seed('payeePaymentMethods/mc', { employeeId: 'c1', status: 'verified', isDefault: true, channel: 'bank', bank: { bankName: 'Stanbic', accountNumber: '12345678' } });

  const first = await h.finance('hr-1', { action: 'generateConsultantFees', year: 2026, month: 11 });
  assert.equal(first.created.length, 1);
  assert.equal(first.skipped.length, 1);
  const item = (await h.db.collection('companies/labyrinth/expenditure_queue').doc('consultant-fee-c1-2026-11').get()).data();
  assert.equal(item.payment.channel, 'bank');
  assert.equal(item.payment.destinationVerified, true);

  const again = await h.finance('hr-1', { action: 'generateConsultantFees', year: 2026, month: 11 });
  assert.equal(again.created.length, 0);
  assert.equal(again.existing.length, 1);
  assert.equal(h.events.filter((e) => e.eventType === 'ConsultantFeeRaised').length, 1);
  await assert.rejects(h.finance('hr-1', { action: 'generateConsultantFees', year: 2026, month: 13 }), (e) => e.code === 'invalid-argument');
});

// ── remittances ─────────────────────────────────────────────────

const REMIT = { action: 'recordRemittance', subsidiaryId: 'zeus-digital', period: '2026-11', taxType: 'paye', amount: 4200000, paidAt: '2026-12-10', reference: 'URA-PRN-123' };

test('a remittance is recorded once per company, month and tax', async () => {
  const h = harness();
  const r = await h.finance('fin-1', REMIT);
  assert.equal(r.remittanceId, 'zeus-digital__2026-11__paye');
  const stored = (await h.db.collection('payrollRemittances').doc(r.remittanceId).get()).data();
  assert.equal(stored.amount, 4200000);
  assert.equal(stored.createdBy, 'fin-1');
  await assert.rejects(h.finance('fin-2', REMIT), (e) => e.code === 'failed-precondition');
  await h.finance('fin-1', { ...REMIT, taxType: 'nssf' });
});

test('a remittance needs a real month, tax, amount, date and reference', () => {
  const bad = (over) => refusedWith(() => plan.planRemittance({ ...REMIT, ...over }, CTX), plan.FinanceRefusal, 'invalid');
  bad({ period: '2026-13' });
  bad({ taxType: 'vat' });
  bad({ amount: 0 });
  bad({ paidAt: '2027-03-01' });
  bad({ reference: '' });
  bad({ subsidiaryId: 'a/b' });
});

test('every event this file emits is registered', () => {
  for (const t of ['PayeePaymentMethodChanged', 'PayrollDisbursementQueued', 'ConsultantFeeRaised', 'PayrollRemittanceRecorded']) {
    assert.ok(DOMAIN_EVENT_TYPES.has(t), t);
  }
});
