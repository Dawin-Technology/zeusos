/**
 * Employment periods — "was this person on the payroll in month X?"
 *
 * Payroll used to answer that question from the employee's CURRENT
 * `employmentStatus` alone. That reads the present tense into the past:
 * the moment someone is terminated they stop existing for every period,
 * including the months they actually worked and were paid. Regenerating
 * an old batch then dropped their payslip, and their final part-month was
 * never payable at all, because the status flip lands before the run.
 *
 * The fix is to ask about the period, not about today. An employee has
 * one or more stints (`Employee.employmentPeriods`); a month is payable
 * if a stint overlaps it. Everything here is pure — no Firestore — so the
 * batch resolver, the calculator gate and the UI can share one answer.
 *
 * Legacy records carry no `employmentPeriods` array. For them a single
 * period is synthesised from `employmentDates` (joiningDate →
 * lastWorkingDate/exitDate), which reproduces the pre-existing proration
 * behaviour exactly, including the "unparseable date = unbounded" case:
 * a null bound is treated as open, never as "not employed". Guessing
 * "not employed" from a date we failed to parse would silently unpay
 * someone.
 */
import type { Employee, EmploymentPeriod } from '../types/employee.types';
import { toDateOrNull } from '../payroll/utils/firestoreDate';

/** A stint resolved to plain Dates. `null` bound = open-ended. */
export interface ResolvedEmploymentPeriod {
  id: string;
  start: Date | null;
  end: Date | null;
  /** True when this stint was synthesised from `employmentDates`. */
  isLegacy: boolean;
  source?: EmploymentPeriod;
}

/** The subset of an employee this module needs — keeps callers testable. */
export type EmploymentPeriodSource = Pick<
  Employee,
  'employmentPeriods' | 'employmentDates'
>;

const LEGACY_PERIOD_ID = 'legacy';

/**
 * All stints, oldest first, resolved to Dates.
 *
 * Entries whose start and end are both unparseable are kept (as a fully
 * open period) rather than dropped — dropping would make the employee
 * look never-employed.
 */
export function resolveEmploymentPeriods(
  employee: EmploymentPeriodSource,
): ResolvedEmploymentPeriod[] {
  const stored = employee.employmentPeriods;

  if (Array.isArray(stored) && stored.length > 0) {
    return stored
      .map((p) => ({
        id: p.id,
        start: toDateOrNull(p.startDate),
        end: toDateOrNull(p.endDate ?? p.exitDate),
        isLegacy: false,
        source: p,
      }))
      .sort(byStartAscending);
  }

  // No history recorded — one period spanning joining → last working day.
  // `lastWorkingDate` is used ahead of `exitDate` because it is the day
  // pay stops; exitDate can be an administrative date after it.
  const dates = employee.employmentDates;
  return [
    {
      id: LEGACY_PERIOD_ID,
      start: toDateOrNull(dates?.joiningDate),
      end: toDateOrNull(dates?.lastWorkingDate ?? dates?.exitDate),
      isLegacy: true,
    },
  ];
}

function byStartAscending(
  a: ResolvedEmploymentPeriod,
  b: ResolvedEmploymentPeriod,
): number {
  // Open-ended starts sort first — they began before anything we know.
  if (!a.start && !b.start) return 0;
  if (!a.start) return -1;
  if (!b.start) return 1;
  return a.start.getTime() - b.start.getTime();
}

/** The currently open stint (no end date), if there is one. */
export function getCurrentEmploymentPeriod(
  employee: EmploymentPeriodSource,
): ResolvedEmploymentPeriod | null {
  const periods = resolveEmploymentPeriods(employee);
  for (let i = periods.length - 1; i >= 0; i--) {
    if (!periods[i].end) return periods[i];
  }
  return null;
}

/**
 * The stint covering any part of the given calendar month, or null.
 *
 * When two stints touch the same month (terminated on the 5th, reinstated
 * on the 20th) the LATER one wins for proration purposes — the current
 * engagement is the one whose terms apply. The month is still payable
 * either way; the caller that needs both days should read
 * `getEmploymentPeriodsForMonth`.
 */
export function getEmploymentPeriodForMonth(
  employee: EmploymentPeriodSource,
  year: number,
  month: number,
): ResolvedEmploymentPeriod | null {
  const overlapping = getEmploymentPeriodsForMonth(employee, year, month);
  return overlapping.length > 0 ? overlapping[overlapping.length - 1] : null;
}

/** Every stint overlapping the given calendar month, oldest first. */
export function getEmploymentPeriodsForMonth(
  employee: EmploymentPeriodSource,
  year: number,
  month: number,
): ResolvedEmploymentPeriod[] {
  const { periodStart, periodEnd } = monthBounds(year, month);
  return resolveEmploymentPeriods(employee).filter((p) =>
    overlapsMonth(p, periodStart, periodEnd),
  );
}

/**
 * True when the employee was on the books for at least one day of the
 * month — regardless of what their status is TODAY.
 */
export function wasEmployedDuringMonth(
  employee: EmploymentPeriodSource,
  year: number,
  month: number,
): boolean {
  return getEmploymentPeriodsForMonth(employee, year, month).length > 0;
}

function overlapsMonth(
  period: ResolvedEmploymentPeriod,
  periodStart: Date,
  periodEnd: Date,
): boolean {
  if (period.start && period.start > periodEnd) return false;
  if (period.end && period.end < periodStart) return false;
  return true;
}

function monthBounds(year: number, month: number): { periodStart: Date; periodEnd: Date } {
  return {
    periodStart: new Date(year, month - 1, 1),
    // Day 0 of the next month = last day of this one, at 23:59:59.999 so
    // a same-day exit stamped with a time still counts as overlapping.
    periodEnd: new Date(year, month, 0, 23, 59, 59, 999),
  };
}

/**
 * Total days of service across all stints, in whole days.
 *
 * `asOf` defaults to now and bounds any open period. Used for tenure
 * where service was declared continuous across a break.
 */
export function getTotalServiceDays(
  employee: EmploymentPeriodSource,
  asOf: Date,
): number {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  return resolveEmploymentPeriods(employee).reduce((total, p) => {
    if (!p.start || p.start > asOf) return total;
    const end = p.end && p.end < asOf ? p.end : asOf;
    return total + Math.max(0, Math.floor((end.getTime() - p.start.getTime()) / MS_PER_DAY) + 1);
  }, 0);
}
