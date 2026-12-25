/**
 * Where a person's pay lives: `employee_pay/{employeeId}`, read only by the
 * people who run payroll (`canRunPayroll()` in firestore.rules). The employee
 * record itself is readable by everyone signed in, so pay must not sit on it.
 *
 * Before this record existed, pay lived in `employees/{id}.customFields`
 * (basicSalary, the four allowances, grossSalary, currency). Until the
 * one-off copy (`scripts/backfill-employee-pay.cjs`) has run, a reader that
 * finds no pay record falls back to those fields; once it has run they are
 * gone. Pure: no Firestore.
 *
 * Lockstep with src/modules/hr-central/services/employeePay.ts.
 */

'use strict';

const EMPLOYEE_PAY_COLLECTION = 'employee_pay';
const ALLOWANCE_FIELDS = ['housingAllowance', 'transportAllowance', 'lunchAllowance', 'otherAllowances'];
/** Every pay key that may sit in a legacy `customFields`; none may stay there. */
const PAY_FIELDS = ['basicSalary', ...ALLOWANCE_FIELDS, 'grossSalary', 'currency'];
const FUNCTIONAL_CURRENCY = 'UGX';

function amount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A normalised pay record from any source shape. Gross is always basic plus every allowance. */
function normalisePay(source) {
  const s = source || {};
  const pay = { basicSalary: amount(s.basicSalary) };
  for (const key of ALLOWANCE_FIELDS) pay[key] = amount(s[key]);
  pay.grossSalary = pay.basicSalary + ALLOWANCE_FIELDS.reduce((sum, key) => sum + pay[key], 0);
  pay.currency = String(s.currency || FUNCTIONAL_CURRENCY).toUpperCase();
  return pay;
}

function hasLegacyPay(employee) {
  const cf = (employee && employee.customFields) || {};
  return PAY_FIELDS.some((key) => Object.prototype.hasOwnProperty.call(cf, key));
}

/** The pay to use: the pay record when there is one, else the legacy customFields. */
function payOf(payRecord, employee) {
  if (payRecord) return normalisePay(payRecord);
  return normalisePay((employee && employee.customFields) || {});
}

/** `customFields.<key>` paths to delete so no pay is left on the readable record. */
function legacyPayPaths(employee) {
  const cf = (employee && employee.customFields) || {};
  return PAY_FIELDS.filter((key) => Object.prototype.hasOwnProperty.call(cf, key)).map((key) => `customFields.${key}`);
}

/**
 * One employee in the one-off copy:
 *   ok     pay record exists and customFields hold no pay
 *   copy   no pay record: write one from customFields, then strip them
 *   strip  pay record exists: only strip the leftover customFields
 *   skip   neither has any pay
 * A pay record that exists is never overwritten.
 */
function planEmployeePayMove(employee, payRecord) {
  const legacy = hasLegacyPay(employee);
  const strip = legacyPayPaths(employee);
  if (payRecord) return legacy ? { action: 'strip', strip } : { action: 'ok', strip: [] };
  if (!legacy) return { action: 'skip', strip: [] };
  return { action: 'copy', pay: normalisePay(employee.customFields), strip };
}

module.exports = {
  EMPLOYEE_PAY_COLLECTION,
  ALLOWANCE_FIELDS,
  PAY_FIELDS,
  normalisePay,
  hasLegacyPay,
  payOf,
  legacyPayPaths,
  planEmployeePayMove,
};
