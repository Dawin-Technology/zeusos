/**
 * Days an employee was on the books in a calendar month — ACROSS every
 * stint that touches it.
 *
 * Proration used to read ONE stint for the month (the latest), so an
 * employee terminated on the 14th and reinstated on the 17th was paid
 * only from the 17th: Shafiq Nsubuga's August 2026 came out as 15 of 31
 * days when he had worked 29. The month is the union of the stints
 * clipped to it; the gap between them is the only unpaid stretch.
 *
 * Pure — no Firestore — so the calculator and the tests share one answer.
 */
import {
  getEmploymentPeriodsForMonth,
  type EmploymentPeriodSource,
} from '../../utils/employmentPeriods';

export interface MonthEmploymentDays {
  /** Calendar days in the month. */
  totalDays: number;
  /** Days covered by at least one stint (0 when none overlaps). */
  workedDays: number;
  /** First covered day of the month, when the first stint starts inside it. */
  effectiveFrom?: Date;
  /** Last covered day of the month, when the last stint ends inside it. */
  effectiveTo?: Date;
  /** How many stints touch the month. */
  stintCount: number;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function computeMonthEmploymentDays(
  employee: EmploymentPeriodSource,
  year: number,
  month: number,
): MonthEmploymentDays {
  const totalDays = new Date(year, month, 0).getDate();
  const monthStart = new Date(year, month - 1, 1);
  const monthEnd = new Date(year, month, 0);
  const stints = getEmploymentPeriodsForMonth(employee, year, month);

  if (stints.length === 0) {
    return { totalDays, workedDays: totalDays, stintCount: 0 };
  }

  // Mark each covered day once, so overlapping or touching stints never
  // count a day twice.
  const covered = new Array<boolean>(totalDays).fill(false);
  let firstStartsInside: Date | undefined;
  let lastEndsInside: Date | undefined;

  for (const stint of stints) {
    const from = stint.start && stint.start > monthStart ? startOfDay(stint.start) : monthStart;
    const to = stint.end && stint.end < monthEnd ? startOfDay(stint.end) : monthEnd;
    if (to < from) continue;
    for (let day = from.getDate(); day <= to.getDate(); day++) covered[day - 1] = true;
    if (stint.start && stint.start > monthStart && (!firstStartsInside || from < firstStartsInside)) {
      firstStartsInside = from;
    }
    if (stint.end && stint.end < monthEnd && (!lastEndsInside || to > lastEndsInside)) {
      lastEndsInside = to;
    }
  }

  const workedDays = covered.filter(Boolean).length;
  // A start inside the month only counts as "joined this month" when no
  // earlier stint already covered day 1; likewise an exit inside the
  // month only counts when no later stint runs to the month's end.
  const effectiveFrom = covered[0] ? undefined : firstStartsInside;
  const effectiveTo = covered[totalDays - 1] ? undefined : lastEndsInside;

  return { totalDays, workedDays, effectiveFrom, effectiveTo, stintCount: stints.length };
}
