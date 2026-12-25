/**
 * Payroll to finance: the plans (pure).
 *
 * Three things leave payroll for finance:
 *  - net pay, one payable per payslip in the company's expenditure queue;
 *  - a consultant's monthly fee, a payable with withholding tax, never a
 *    payslip;
 *  - a statutory remittance (PAYE, NSSF, LST), recorded once it is paid.
 *
 * Every payable is born `pending`: finance approves and pays it. This file
 * decides; `payroll-finance.js` reads and writes.
 */

'use strict';

const { payOf } = require('./employeePay');

const { destinationFromMethod, normalizeNetwork } = require('./payeeMethodPolicy');

/** Withholding on resident professional and consultancy fees (Uganda). */
const CONSULTANT_WHT_RATE_PERCENT = 6;
const FUNCTIONAL_CURRENCY = 'UGX';
const QUEUEABLE_BATCH_STATUSES = Object.freeze(['approved', 'processing_payment']);
const ON_BOOKS_STATUSES = Object.freeze(['active', 'probation', 'on_leave']);
const REMITTANCE_TAX_TYPES = Object.freeze(['paye', 'nssf', 'lst']);

class FinanceRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const refuse = (code, message) => { throw new FinanceRefusal(code, message); };

function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v.toDate === 'function') return v.toDate();
  if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
  if (typeof v._seconds === 'number') return new Date(v._seconds * 1000);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const periodOf = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

function monthLabel(year, month) {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function assertPeriod(year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 2000 || year > 2100) {
    refuse('invalid', 'Year and month are required.');
  }
}

// ── net pay ────────────────────────────────────────────────────

/** Payroll's payment method → finance's channel. */
function channelOf(paymentMethod) {
  switch (paymentMethod) {
    case 'bank_transfer': return 'bank';
    case 'mobile_money': return 'mobile_money';
    case 'cheque': return 'cheque';
    default: return 'cash';
  }
}

/** The destination the payslip itself recorded when it was calculated. */
function destinationFromPayslip(payslip) {
  const channel = channelOf(payslip.paymentMethod);
  if (channel === 'bank' && payslip.bankDetails) {
    const b = payslip.bankDetails;
    return { bankName: b.bankName || null, bankCode: b.bankCode || null, accountNumber: b.accountNumber || null, accountName: b.accountName || null };
  }
  if (channel === 'mobile_money' && payslip.mobileMoneyDetails) {
    const m = payslip.mobileMoneyDetails;
    return { momoNumber: m.phoneNumber || null, momoNetwork: normalizeNetwork(m.provider) || null, registeredName: m.registeredName || null };
  }
  return {};
}

function assertBatchQueueable(batch) {
  if (!batch) refuse('not_found', 'That payroll batch was not found.');
  if (!QUEUEABLE_BATCH_STATUSES.includes(batch.status)) {
    refuse('wrong_state', 'Only an approved batch can be sent to finance.');
  }
  if (!batch.subsidiaryId) refuse('wrong_state', 'The batch has no company.');
}

/** One id per payslip, so sending a batch twice creates nothing twice. */
const salaryPayableId = (payslipId) => `salary-${payslipId}`;

/**
 * Plan the payable for one payslip.
 * @returns {{queue:false, code:string} | {queue:true, id:string, doc:object}}
 */
function planSalaryPayable(payslip, batch, defaultMethod, ctx) {
  // A person split across companies is paid once, in full, by their own
  // company's batch. The other batches carry them for cost only.
  if (payslip.subsidiaryId !== batch.subsidiaryId) return { queue: false, code: 'not_host' };
  if (payslip.expenditureQueueId) return { queue: false, code: 'already_queued' };
  const net = Math.round(Number(payslip.netPay) || 0);
  if (!(net > 0)) return { queue: false, code: 'zero_net' };

  const channel = channelOf(payslip.paymentMethod);
  const useMethod = !!defaultMethod && defaultMethod.status === 'verified' && defaultMethod.channel === channel;
  const period = periodOf(batch.year, batch.month);
  const name = payslip.employeeName || payslip.employeeId;
  return {
    queue: true,
    id: salaryPayableId(payslip.id),
    doc: {
      companyId: batch.subsidiaryId,
      subsidiaryId: payslip.subsidiaryId,
      description: `Salary: ${name}${payslip.employeeNumber ? ` (${payslip.employeeNumber})` : ''} ${period}`,
      category: 'labor',
      amount: net,
      currency: FUNCTIONAL_CURRENCY,
      amountUGX: net,
      sourceType: 'salary',
      sourceId: `payroll-${payslip.id}`,
      vendor: name,
      commitmentLevel: 'committed',
      payment: {
        payeeType: 'employee',
        payeeId: payslip.employeeId,
        payeeName: name,
        channel,
        paymentMethodId: useMethod ? defaultMethod.id : null,
        destinationVerified: useMethod,
        destination: useMethod ? destinationFromMethod(defaultMethod) : destinationFromPayslip(payslip),
        netAmount: net,
      },
      status: 'pending',
      priorityTier: 'HIGH',
      compositeScore: 80,
      payrollBatchId: batch.id,
      payrollPeriod: period,
      requestedDate: ctx.now,
      earliestDate: ctx.now,
      scheduledDate: ctx.now,
      latestDate: toDate(batch.paymentDate) || ctx.now,
      statusHistory: [{ from: '', to: 'pending', changedBy: ctx.uid, changedAt: ctx.now, reason: `Payroll ${period} sent to finance` }],
      createdBy: ctx.uid,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    },
  };
}

// ── consultant fees ────────────────────────────────────────────

const isConsultant = (employee) => !!employee && employee.employmentType === 'consultant';
const consultantFeeId = (employeeId, year, month) => `consultant-fee-${employeeId}-${periodOf(year, month)}`;

/**
 * Plan one consultant's fee for one month.
 * @returns {{mint:false, code:string, reason:string} | {mint:true, id:string, doc:object}}
 */
function planConsultantFee(employee, year, month, ctx) {
  const e = employee || {};
  const name = e.fullName || `${e.firstName || ''} ${e.lastName || ''}`.trim() || e.id;
  const skip = (code, reason) => ({ mint: false, code, reason });
  if (!e.id) return skip('no_id', 'Employee has no id.');
  if (!isConsultant(e)) return skip('not_a_consultant', `${name} is not a consultant and is paid through payroll.`);
  if (e.isDeleted) return skip('deleted', `${name} is deleted.`);
  if (!ON_BOOKS_STATUSES.includes(e.employmentStatus)) return skip('not_current', `${name} is not currently engaged.`);

  const monthEnd = new Date(year, month, 0, 23, 59, 59);
  const monthStart = new Date(year, month - 1, 1);
  const dates = e.employmentDates || {};
  const joined = toDate(dates.joiningDate);
  if (joined && joined > monthEnd) return skip('not_yet_engaged', `${name} is engaged from ${joined.toISOString().slice(0, 10)}.`);
  const left = toDate(dates.lastWorkingDate || dates.exitDate);
  if (left && left < monthStart) return skip('engagement_ended', `${name}'s engagement ended ${left.toISOString().slice(0, 10)}.`);

  // The fee is the basic pay on the pay record (lib/employeePay.js), or on a not-yet-moved employee record.
  const pay = payOf((ctx && ctx.payRecord) || null, e);
  const fee = pay.basicSalary;
  if (!(fee > 0)) return skip('no_fee', `${name} has no monthly fee on record.`);
  if (!e.subsidiaryId) return skip('no_company', `${name} has no company to owe the fee from.`);
  const currency = pay.currency;
  if (currency !== FUNCTIONAL_CURRENCY) return skip('other_currency', `${name}'s fee is in ${currency}; raise it by hand.`);

  const amount = Math.round(fee);
  const whtAmount = Math.round((amount * CONSULTANT_WHT_RATE_PERCENT) / 100);
  const period = periodOf(year, month);
  return {
    mint: true,
    id: consultantFeeId(e.id, year, month),
    doc: {
      companyId: e.subsidiaryId,
      subsidiaryId: e.subsidiaryId,
      description: `Consultancy fee: ${name}, ${monthLabel(year, month)}`,
      category: 'professional_fees',
      amount,
      currency,
      amountUGX: amount,
      sourceType: 'vendor',
      sourceKind: 'consultant_fee',
      sourceId: `${e.id}-${period}`,
      vendor: name,
      commitmentLevel: 'committed',
      payment: {
        payeeType: 'employee',
        payeeId: String(e.id),
        payeeName: name,
        channel: null,
        paymentMethodId: null,
        destinationVerified: false,
        destination: {},
        withholding: { ratePercent: CONSULTANT_WHT_RATE_PERCENT, amount: whtAmount },
        netAmount: amount - whtAmount,
      },
      status: 'pending',
      priorityTier: 'HIGH',
      compositeScore: 70,
      feePeriod: period,
      requestedDate: ctx.now,
      earliestDate: ctx.now,
      scheduledDate: ctx.now,
      latestDate: monthEnd,
      statusHistory: [{ from: '', to: 'pending', changedBy: ctx.uid, changedAt: ctx.now, reason: `Consultancy fee for ${period}` }],
      createdBy: ctx.uid,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    },
  };
}

/** Point a consultant's payable at their default verified method, if any. */
function withDefaultMethod(doc, method) {
  if (!method || method.status !== 'verified') return doc;
  return {
    ...doc,
    payment: {
      ...doc.payment,
      channel: method.channel,
      paymentMethodId: method.id,
      destinationVerified: true,
      destination: destinationFromMethod(method),
    },
  };
}

// ── remittances ────────────────────────────────────────────────

const remittanceId = (subsidiaryId, period, taxType) => `${subsidiaryId}__${period}__${taxType}`;

function planRemittance(input, ctx) {
  const i = input || {};
  const subsidiaryId = String(i.subsidiaryId || '').trim();
  if (!subsidiaryId || subsidiaryId.includes('/')) refuse('invalid', 'Choose the company.');
  const period = String(i.period || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) refuse('invalid', 'The period is a month, such as 2026-11.');
  if (!REMITTANCE_TAX_TYPES.includes(i.taxType)) refuse('invalid', 'Choose PAYE, NSSF or LST.');
  const amount = Math.round(Number(i.amount));
  if (!(Number.isFinite(amount) && amount > 0)) refuse('invalid', 'Enter the amount paid.');
  const paidAt = toDate(i.paidAt);
  if (!paidAt) refuse('invalid', 'Enter the date it was paid.');
  if (paidAt.getTime() > ctx.now.getTime() + 24 * 3600 * 1000) refuse('invalid', 'The payment date is in the future.');
  const reference = String(i.reference || '').trim();
  if (reference.length < 3) refuse('invalid', 'Enter the payment reference.');
  return {
    id: remittanceId(subsidiaryId, period, i.taxType),
    doc: {
      subsidiaryId,
      period,
      taxType: i.taxType,
      amount,
      currency: FUNCTIONAL_CURRENCY,
      reference,
      paidAt,
      batchId: i.batchId ? String(i.batchId) : null,
      status: 'paid',
      createdBy: ctx.uid,
      createdAt: ctx.now,
    },
  };
}

module.exports = {
  CONSULTANT_WHT_RATE_PERCENT,
  QUEUEABLE_BATCH_STATUSES,
  REMITTANCE_TAX_TYPES,
  FinanceRefusal,
  assertPeriod,
  periodOf,
  channelOf,
  assertBatchQueueable,
  salaryPayableId,
  planSalaryPayable,
  isConsultant,
  consultantFeeId,
  planConsultantFee,
  withDefaultMethod,
  remittanceId,
  planRemittance,
};
