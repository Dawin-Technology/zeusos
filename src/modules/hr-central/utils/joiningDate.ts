/**
 * Joining-date rules shared by the employee form, the Zod schemas and the
 * employee service.
 *
 * The rule exists because the form used to turn a BLANK joining date into
 * `new Date()` before validation ran, so an unset field silently became the
 * instant the record was saved. `joiningDate` drives service length, leave
 * eligibility and accrual, probation dates and gratuity, so two staff who had
 * been around for years would read as having joined minutes apart.
 *
 * One parser, one set of bounds, one message per failure — so the inline form
 * error, the schema rejection and the service refusal all say the same thing.
 */

/** Earliest joining date the system accepts. Nothing on the books predates this. */
export const JOINING_DATE_MIN = '1950-01-01';

/** How far ahead a joining date may sit — a signed offer for next year is fine, 2099 is a typo. */
export const JOINING_DATE_MAX_FUTURE_DAYS = 366;

export type JoiningDateResult =
  | { ok: true; iso: string; date: Date }
  | { ok: false; reason: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse a joining date from the form (`YYYY-MM-DD` from a date input) or an
 * ISO datetime (what the create schema receives). Never substitutes a default:
 * a blank value is an error, not "today".
 */
export function parseJoiningDate(input: string | null | undefined, today: Date = new Date()): JoiningDateResult {
  const raw = (input ?? '').trim();
  if (!raw) return { ok: false, reason: 'Joining date is required' };

  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, reason: 'Joining date is not a valid date' };
  }
  // V8 parses an ISO calendar day it cannot represent by rolling it over
  // (`2024-02-30` → 1 March) instead of failing. A day that does not round-trip
  // was never a real date.
  const isoCalendarDay = /^(\d{4}-\d{2}-\d{2})(?:T[\d:.]+Z)?$/.exec(raw);
  if (isoCalendarDay && !date.toISOString().startsWith(isoCalendarDay[1])) {
    return { ok: false, reason: 'Joining date is not a valid date' };
  }

  if (date.getTime() < new Date(JOINING_DATE_MIN).getTime()) {
    return { ok: false, reason: `Joining date cannot be before ${JOINING_DATE_MIN}` };
  }

  const latest = today.getTime() + JOINING_DATE_MAX_FUTURE_DAYS * DAY_MS;
  if (date.getTime() > latest) {
    return { ok: false, reason: 'Joining date cannot be more than a year in the future' };
  }

  return { ok: true, iso: date.toISOString(), date };
}

/** The failure message for a value, or `null` when it is acceptable. */
export function joiningDateProblem(input: string | null | undefined, today?: Date): string | null {
  const result = parseJoiningDate(input, today);
  return result.ok ? null : result.reason;
}

/** Predicate form for Zod `.refine()`. */
export function isValidJoiningDate(input: string | null | undefined, today?: Date): boolean {
  return parseJoiningDate(input, today).ok;
}

export const JOINING_DATE_RULE = `Joining date must be a real date between ${JOINING_DATE_MIN} and one year from today`;
