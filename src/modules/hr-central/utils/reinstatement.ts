/**
 * Reinstatement — bringing a terminated employee back.
 *
 * The rule this module exists to enforce: **coming back never edits the
 * past.** The stint that ended keeps its own start and end dates, so the
 * months it covered still prorate and still pay exactly as they did. The
 * return opens a NEW stint alongside it.
 *
 * Doing it the obvious way — flipping `employmentStatus` back to active
 * and clearing `exitDate` — loses the only record of when the employee
 * actually left. Payroll then reads the live record as "employed
 * throughout", and regenerating the exit month pays a full month for a
 * part-month that was correctly prorated at the time. Same class of
 * silent restatement as recalculating a closed period at today's salary.
 *
 * The reverse mistake is creating a second employee record for the
 * returner. That splits their payslip history across two ids, duplicates
 * their employee number, and breaks every year-to-date and P9 figure. One
 * person, one record, many periods.
 *
 * Pure: no Firestore access. The service applies the returned plan.
 */
import { Timestamp } from 'firebase/firestore';
import type {
  Employee,
  EmploymentPeriod,
  EmploymentStatus,
  ReinstateEmployeeInput,
} from '../types/employee.types';
import { toDateOrNull } from '../payroll/utils/firestoreDate';

/** Statuses a reinstatement can start from. */
export const TERMINAL_EMPLOYMENT_STATUSES = [
  'terminated',
  'resigned',
  'retired',
] as const satisfies readonly EmploymentStatus[];

export type TerminalEmploymentStatus = (typeof TERMINAL_EMPLOYMENT_STATUSES)[number];

export function isTerminalStatus(status: EmploymentStatus): status is TerminalEmploymentStatus {
  return (TERMINAL_EMPLOYMENT_STATUSES as readonly string[]).includes(status);
}

export interface ReinstatementPlan {
  /** Field updates to apply to the employee document. */
  updates: Record<string, unknown>;
  /**
   * Top-level fields to REMOVE (deleteField) rather than overwrite.
   * `updateDoc` cannot clear a field by assigning undefined, and leaving
   * a stale `terminationReason` on an active employee is how a reinstated
   * person still reads as dismissed on every report.
   */
  clearFields: string[];
  /** The full period array being written, oldest first. */
  periods: EmploymentPeriod[];
  /** The stint that had ended, now archived with its dates intact. */
  closedPeriod: EmploymentPeriod;
  /** The stint being opened by this reinstatement. */
  newPeriod: EmploymentPeriod;
}

/** Employee fields the planner reads. Keeps the tests free of full fixtures. */
export type ReinstatementSubject = Pick<
  Employee,
  | 'employmentStatus'
  | 'employmentType'
  | 'employmentDates'
  | 'employmentPeriods'
  | 'systemAccess'
  | 'terminationReason'
  | 'terminationNotes'
  | 'customFields'
>;

/**
 * Validate a reinstatement, returning the reasons it cannot proceed.
 * Empty array = valid.
 */
export function validateReinstatement(
  employee: ReinstatementSubject,
  input: Pick<ReinstateEmployeeInput, 'reinstatementDate' | 'newStatus'>,
): string[] {
  const errors: string[] = [];

  if (!isTerminalStatus(employee.employmentStatus)) {
    errors.push(
      `Only a terminated, resigned or retired employee can be reinstated (this one is ${employee.employmentStatus}).`,
    );
  }

  const reinstatementDate = toDateOrNull(input.reinstatementDate);
  if (!reinstatementDate) {
    errors.push('Reinstatement date is not a valid date.');
    return errors;
  }

  // A return dated before the exit would make the two stints overlap, and
  // an overlap means two employment windows claim the same month — the
  // engine would have to guess which one prorates it.
  const lastDay = lastWorkingDayOf(employee);
  if (lastDay && reinstatementDate <= lastDay) {
    errors.push(
      `Reinstatement date must be after the last working day (${lastDay.toISOString().slice(0, 10)}). ` +
        'To correct a termination that should never have happened, reverse it rather than reinstating.',
    );
  }

  return errors;
}

function lastWorkingDayOf(employee: ReinstatementSubject): Date | null {
  const fromDates = toDateOrNull(
    employee.employmentDates?.lastWorkingDate ?? employee.employmentDates?.exitDate,
  );

  // The MOST RECENT period is the one that just ended — not merely the
  // most recent one carrying an end date. Scanning for "the last closed
  // period" would return a stint from years ago whenever the current one
  // was terminated without its end being stamped.
  const periods = employee.employmentPeriods;
  if (Array.isArray(periods) && periods.length > 0) {
    const last = periods[periods.length - 1];
    return toDateOrNull(last.endDate ?? last.exitDate) ?? fromDates;
  }

  return fromDates;
}

/**
 * Build the document changes for a reinstatement.
 *
 * Throws if the reinstatement is invalid — callers that want to render
 * the reasons should call {@link validateReinstatement} first.
 */
export function buildReinstatementPlan(
  employee: ReinstatementSubject,
  input: ReinstateEmployeeInput,
  context: { now: Date; performedBy: string },
): ReinstatementPlan {
  const errors = validateReinstatement(employee, input);
  if (errors.length > 0) {
    throw new Error(errors.join(' '));
  }

  const reinstatementDate = toDateOrNull(input.reinstatementDate)!;
  const nowTs = Timestamp.fromDate(context.now);

  const periods = archiveClosedPeriods(employee);
  const closedPeriod = periods[periods.length - 1];

  const newPeriod: EmploymentPeriod = {
    id: `period-${periods.length + 1}`,
    startDate: Timestamp.fromDate(reinstatementDate),
    reinstatement: {
      reinstatedAt: nowTs,
      reinstatedBy: context.performedBy,
      reason: input.reason,
      serviceContinuity: input.serviceContinuity,
      previousStatus: employee.employmentStatus,
    },
  };

  const allPeriods = [...periods, newPeriod];

  // `joiningDate` stays the FIRST-EVER start under continuous service and
  // moves to the return date on a break in service. It drives tenure,
  // leave accrual and notice entitlement; proration reads the period
  // array instead, so this choice cannot misprice a payslip either way.
  const originalJoining = periods[0]?.startDate ?? employee.employmentDates?.joiningDate;
  const joiningDate =
    input.serviceContinuity === 'continuous'
      ? originalJoining
      : Timestamp.fromDate(reinstatementDate);

  // Rebuild the dates map WITHOUT the exit fields. Nested keys can't be
  // deleted by assigning undefined, and the exit dates are not lost —
  // they are on the archived period.
  const {
    exitDate: _exitDate,
    lastWorkingDate: _lastWorkingDate,
    noticeDate: _noticeDate,
    ...keptDates
  } = employee.employmentDates ?? {};

  const employmentType = input.employmentType ?? employee.employmentType;

  const updates: Record<string, unknown> = {
    employmentStatus: input.newStatus,
    employmentType,
    employmentPeriods: allPeriods,
    employmentDates: {
      ...keptDates,
      // Omitted rather than written as undefined when the record never
      // had a usable joining date — a Firestore write containing
      // undefined is rejected outright.
      ...(joiningDate ? { joiningDate } : {}),
      ...(input.newStatus === 'probation'
        ? { probationStartDate: Timestamp.fromDate(reinstatementDate) }
        : {}),
    },
  };

  // A returning employee whose login was switched off at termination gets
  // it back only when the caller asks — access is a separate decision
  // from payroll, and re-enabling it silently is the wrong default.
  if (input.restoreSystemAccess && employee.systemAccess) {
    updates.systemAccess = { ...employee.systemAccess, isActive: true };
  }

  if (typeof input.basicSalary === 'number') {
    updates.customFields = {
      ...(employee.customFields ?? {}),
      basicSalary: input.basicSalary,
    };
  }

  return {
    updates,
    clearFields: ['terminationReason', 'terminationNotes'],
    periods: allPeriods,
    closedPeriod,
    newPeriod,
  };
}

/**
 * Return the employee's periods with the ended stint recorded.
 *
 * For someone terminated before this feature existed there is no period
 * array at all, so the closed stint is materialised from
 * `employmentDates` + the termination fields — the same synthesis the
 * payroll window resolver uses, written down once so the record no
 * longer depends on fields the reinstatement is about to clear.
 */
function archiveClosedPeriods(employee: ReinstatementSubject): EmploymentPeriod[] {
  const stored = employee.employmentPeriods;
  const endStatus = employee.employmentStatus as TerminalEmploymentStatus;

  if (Array.isArray(stored) && stored.length > 0) {
    const periods = [...stored];
    const last = periods[periods.length - 1];
    if (!last.endDate && !last.exitDate) {
      periods[periods.length - 1] = closePeriod(last, employee, endStatus);
    }
    return periods;
  }

  const dates = employee.employmentDates ?? ({} as Employee['employmentDates']);
  return [
    closePeriod(
      // Conditional spread: Firestore rejects a document containing an
      // undefined value, and a period with no start reads as
      // open-ended, which is the safe interpretation of a date we could
      // not find (never "was not employed").
      { id: 'period-1', ...(dates.joiningDate ? { startDate: dates.joiningDate } : {}) } as EmploymentPeriod,
      employee,
      endStatus,
    ),
  ];
}

function closePeriod(
  period: EmploymentPeriod,
  employee: ReinstatementSubject,
  endStatus: TerminalEmploymentStatus,
): EmploymentPeriod {
  const dates = employee.employmentDates;
  const closed: EmploymentPeriod = {
    ...period,
    endStatus,
  };

  const endDate = dates?.lastWorkingDate ?? dates?.exitDate;
  if (endDate) closed.endDate = endDate;
  if (dates?.exitDate) closed.exitDate = dates.exitDate;
  if (employee.terminationReason) closed.endReason = employee.terminationReason;
  if (employee.terminationNotes) closed.endNotes = employee.terminationNotes;

  return closed;
}
