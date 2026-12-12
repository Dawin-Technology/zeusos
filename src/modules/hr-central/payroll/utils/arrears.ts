/**
 * Retroactive pay (arrears) computation.
 *
 * A raise awarded in June but effective in January does NOT mean January's
 * payslip should be rewritten. January was paid at the old rate and PAYE
 * was remitted on that figure; restating it would misstate a return that
 * has already been filed. The entitlement gap is instead paid forward as
 * separate `arrears` earnings lines on a future payslip, each tagged with
 * the period it covers — which is what EarningsItem's `metadata.period`
 * was always for.
 *
 * Arrears are therefore taxed on receipt, in the month they are paid. That
 * is the standard treatment and it leaves prior filings untouched.
 *
 * Two sources, deliberately kept distinct:
 *
 *   'payslip' — the period has a saved payslip, so the shortfall is derived
 *               from what that payslip actually paid. Exact.
 *   'manual'  — the period has no payslip at all. This is not hypothetical:
 *               promotions here have effective dates predating every record
 *               in the system (payroll ran manually before June 2026, and
 *               the earliest stored payslip is January 2026). Those periods
 *               are REPORTED as gaps rather than estimated, because guessing
 *               what a manual payroll paid is how you underpay someone
 *               quietly.
 */

import type { EmployeePayroll } from '../types/payroll.types';
import { decomposePayroll } from './payMovement';

export interface ArrearsPeriod {
  /** 'YYYY-MM' */
  period: string;
  year: number;
  month: number;
  /** Contracted rate the payslip actually paid, before proration. */
  paidRate: number;
  /** Contracted rate the employee was entitled to for this period. */
  entitledRate: number;
  /**
   * Fraction of the month the shortfall applies to. Combines the payslip's
   * own proration (a part-month joiner/leaver is owed a part-month arrear)
   * with the portion of the month the revision was effective for.
   */
  factor: number;
  /** Shortfall for this period, rounded to whole currency. */
  amount: number;
  source: 'payslip';
}

export interface ArrearsGap {
  period: string;
  year: number;
  month: number;
  reason: 'no_payslip';
}

export interface ArrearsSkipped {
  period: string;
  year: number;
  month: number;
  /** The rate that period's payslip already records. */
  paidRate: number;
  reason: 'at_or_above_new_rate';
}

export interface ArrearsComputation {
  periods: ArrearsPeriod[];
  /** Periods inside the retroactive window with no payslip to compute from. */
  gaps: ArrearsGap[];
  /**
   * Periods whose payslip already records the new rate or better, so they
   * contribute nothing.
   *
   * Reported rather than silently dropped, because this is the single most
   * dangerous case in the whole computation: a payslip that was RESTATED to
   * the new rate after being PAID at the old one looks identical to one that
   * was genuinely paid correctly. Against live data that difference was
   * 793,886 computed versus 3,969,430 actually owed — with no error raised.
   * Anything showing these to a user must treat them as a question, not a
   * confirmation.
   */
  skipped: ArrearsSkipped[];
  /** Sum of computed periods only. Gaps and skips are NOT estimated in. */
  totalAmount: number;
  monthsCovered: number;
}

function periodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** Inclusive list of {year, month} from one period to another. */
function enumeratePeriods(
  fromYear: number,
  fromMonth: number,
  toYear: number,
  toMonth: number
): Array<{ year: number; month: number }> {
  const out: Array<{ year: number; month: number }> = [];
  let y = fromYear;
  let m = fromMonth;
  // Guard against an inverted range producing an unbounded loop.
  while (y < toYear || (y === toYear && m <= toMonth)) {
    out.push({ year: y, month: m });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * Portion of a month a revision is effective for.
 *
 * Effective on the 1st — by far the common case, and the case here — gives
 * 1. Mid-month gives the remaining share of the month.
 */
function effectiveFactorFor(
  year: number,
  month: number,
  effectiveDate: Date
): number {
  if (effectiveDate.getFullYear() !== year || effectiveDate.getMonth() + 1 !== month) {
    return 1;
  }
  const total = daysInMonth(year, month);
  const day = effectiveDate.getDate();
  return (total - day + 1) / total;
}

export interface ComputeArrearsInput {
  /** Rate the employee became entitled to. */
  newBasicSalary: number;
  /** When the new rate takes effect. */
  effectiveDate: Date;
  /**
   * Every saved payslip for the employee. Order does not matter; periods
   * outside the retroactive window are ignored.
   */
  payrolls: EmployeePayroll[];
  /**
   * Last period to claim arrears for, inclusive — normally the most recent
   * period already paid at the old rate. Periods after this are excluded
   * because the new rate applies to them directly, not as arrears.
   */
  upTo: { year: number; month: number };
}

/**
 * Compute per-period arrears between an effective date and a cut-off.
 *
 * A period contributes only when it was actually UNDERPAID — a payslip
 * already at or above the new rate yields nothing, so re-running after some
 * periods have been corrected cannot double-count.
 */
export function computeArrears(input: ComputeArrearsInput): ArrearsComputation {
  const { newBasicSalary, effectiveDate, payrolls, upTo } = input;

  const fromYear = effectiveDate.getFullYear();
  const fromMonth = effectiveDate.getMonth() + 1;

  // An effective date after the cut-off means there is nothing retroactive.
  if (fromYear > upTo.year || (fromYear === upTo.year && fromMonth > upTo.month)) {
    return { periods: [], gaps: [], skipped: [], totalAmount: 0, monthsCovered: 0 };
  }

  const byPeriod = new Map<string, EmployeePayroll>();
  for (const p of payrolls) {
    byPeriod.set(periodKey(p.year, p.month), p);
  }

  const periods: ArrearsPeriod[] = [];
  const gaps: ArrearsGap[] = [];
  const skipped: ArrearsSkipped[] = [];

  for (const { year, month } of enumeratePeriods(fromYear, fromMonth, upTo.year, upTo.month)) {
    const key = periodKey(year, month);
    const payroll = byPeriod.get(key);

    if (!payroll) {
      gaps.push({ period: key, year, month, reason: 'no_payslip' });
      continue;
    }

    // basicRate recovers the contracted rate from the prorated figure, so a
    // part-month payslip is not mistaken for a lower salary.
    const { basicRate: paidRate } = decomposePayroll(payroll);
    const shortfallRate = newBasicSalary - paidRate;

    if (shortfallRate <= 0) {
      // Reported, not silently dropped — see ArrearsSkipped.
      skipped.push({ period: key, year, month, paidRate, reason: 'at_or_above_new_rate' });
      continue;
    }

    const payslipFactor = payroll.proration?.prorationFactor ?? 1;
    const factor = payslipFactor * effectiveFactorFor(year, month, effectiveDate);
    const amount = Math.round(shortfallRate * factor);

    if (amount <= 0) continue;

    periods.push({
      period: key,
      year,
      month,
      paidRate,
      entitledRate: newBasicSalary,
      factor,
      amount,
      source: 'payslip',
    });
  }

  return {
    periods,
    gaps,
    skipped,
    totalAmount: periods.reduce((s, p) => s + p.amount, 0),
    monthsCovered: periods.length,
  };
}

/**
 * Collapse computed arrears into the earnings lines a payslip will carry.
 *
 * One line per period rather than a single lump, so a payslip states what
 * it is settling and for when. `metadata.period` is the field EarningsItem
 * already reserves for exactly this.
 */
export function arrearsEarningsDescriptions(
  computation: ArrearsComputation,
  label = 'Salary arrears'
): Array<{ description: string; amount: number; period: string }> {
  return computation.periods.map((p) => ({
    description: `${label} — ${p.period}`,
    amount: p.amount,
    period: p.period,
  }));
}
