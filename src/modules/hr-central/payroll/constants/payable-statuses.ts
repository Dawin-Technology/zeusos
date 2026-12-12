/**
 * Employment statuses that payroll pays.
 *
 * Single source of truth shared by the batch employee resolver
 * (payroll-batch.service), the per-employee calculator gate
 * (payroll-calculator.service) and the live payroll view
 * (PayrollPage). These three previously each carried their own copy
 * and the PayrollPage copy had drifted (it dropped `on_leave`), so
 * the live view disagreed with what a generated batch actually paid.
 *
 * Firestore constraint: this list is used inside `in` filters that
 * are combined with other `in` filters. Firestore caps a query at 30
 * disjunction combinations, so the employee-id chunk size in
 * getEmployeesForBatch must satisfy chunk × statuses ≤ 30. Growing
 * this list (e.g. adding 'notice_period') requires shrinking that
 * chunk size accordingly.
 */
import type { EmploymentStatus } from '../../types/employee.types';
import { isTerminalEmploymentStatus } from '../../config/employee.constants';
import {
  getCurrentEmploymentPeriod,
  getEmploymentPeriodsForMonth,
  wasEmployedDuringMonth,
  type EmploymentPeriodSource,
} from '../../utils/employmentPeriods';

export const PAYABLE_EMPLOYMENT_STATUSES = [
  'active',
  'probation',
  'on_leave',
] as const satisfies readonly EmploymentStatus[];

export type PayableEmploymentStatus = (typeof PAYABLE_EMPLOYMENT_STATUSES)[number];

/** The slice of an employee the payable gate reads. */
export type PayableGateSource = EmploymentPeriodSource & {
  employmentStatus: EmploymentStatus;
  employmentType?: string;
};

/**
 * Is this person paid THROUGH PAYROLL at all?
 *
 * A consultant (`employmentType: 'consultant'`) is on the HR register like
 * anyone else — directory, org chart, access, tasks — but is never a
 * payslip: no PAYE, NSSF or leave. Their monthly fee is a professional-
 * services PAYABLE with 6% WHT, minted by the `generateConsultantFees`
 * callable (`functions/src/lib/consultantFeePlan.js`). Owner decision
 * 2026-10-08, after Deborah Kiconco was set up as a contract employee.
 */
export function isOnPayroll(employee: { employmentType?: string | null }): boolean {
  return employee.employmentType !== 'consultant';
}

/**
 * A leaver whose exit was never recorded: terminal status, but the stint
 * that should have ended is still open (no `lastWorkingDate` / `exitDate`,
 * and no closed `employmentPeriods` entry).
 *
 * Such a record cannot be paid for ANY month with confidence — the status
 * says they left, the dates say they never did — so payroll must not
 * enumerate them. Left in, the open stint reads as "employed forever" and
 * they surface in every future batch as an `errors[]` entry ("No active
 * contract found"), which is how six imported ex-staff stubs produced
 * "Calculated 15 of 21 employees, 6 failed" on PAY-DAW-202608-01. Fix the
 * record (record the last working day), not the batch.
 */
export function isTerminalWithoutRecordedExit(employee: PayableGateSource): boolean {
  return (
    isTerminalEmploymentStatus(employee.employmentStatus) &&
    getCurrentEmploymentPeriod(employee) !== null
  );
}

/**
 * Is this employee payable for a SPECIFIC month?
 *
 * The status list above answers "would we pay this person today". A
 * payroll batch pays a month, and those are different questions the
 * moment somebody leaves: termination flips the status instantly, so a
 * status-only test erases the leaver from the month they worked, from
 * their final prorated part-month, and from every batch already run.
 *
 * Rules, together:
 *   - a payable status (active / probation / on_leave) is paid for any
 *     month the employee was on the books;
 *   - a terminal status (terminated / resigned / retired) is paid ONLY for
 *     months covered by a CLOSED stint — the months they actually worked,
 *     up to and including the recorded last working day. An open stint on
 *     a leaver is an unrecorded exit, not employment; see
 *     `isTerminalWithoutRecordedExit`. Never pay a leaver for a month
 *     after they left, or for any month when we do not know when that was;
 *   - `suspended` and `notice_period` remain excluded, unchanged.
 */
export function isPayableForPeriod(
  employee: PayableGateSource,
  year: number,
  month: number,
): boolean {
  // A consultant is paid by fee note, never by payslip — whatever the month.
  if (!isOnPayroll(employee)) return false;

  const status = employee.employmentStatus;

  if ((PAYABLE_EMPLOYMENT_STATUSES as readonly string[]).includes(status)) {
    return wasEmployedDuringMonth(employee, year, month);
  }

  if (isTerminalEmploymentStatus(status)) {
    // Only a stint with a known end can vouch for a leaver's month. An
    // open stint here means the exit was never recorded — its "coverage"
    // of the month is the absence of a date, not evidence of work.
    return getEmploymentPeriodsForMonth(employee, year, month).some(
      (period) => period.end !== null,
    );
  }

  return false;
}
