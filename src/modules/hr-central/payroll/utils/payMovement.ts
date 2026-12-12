/**
 * Pay movement decomposition.
 *
 * Basic pay is the baseline. Everything else that moves a payslip is
 * operational — overtime worked, advances recovered, deductions applied —
 * and month-to-month noise in those lines routinely swamps the one signal
 * that actually matters: whether the underlying salary changed.
 *
 * A worked example from production: one employee's net pay ranged from
 * 85,876 to 293,344 across six months on a completely flat basic salary,
 * driven entirely by overtime and voluntary deductions. Another's net
 * jumped 376k in a month with two drivers pulling the same way. Neither is
 * distinguishable from a raise by looking at gross or net.
 *
 * So this module separates:
 *   - the BASIC RATE (contracted monthly pay before proration) — a change
 *     here means a salary revision, correction, or a restatement, and is
 *     the thing worth flagging
 *   - PRORATION — basic can fall because someone joined or left mid-month
 *     without the rate changing at all. Reported as its own driver so it is
 *     never mistaken for a pay cut.
 *   - OPERATIONS — overtime, arrears, bonuses
 *   - RECOVERIES — salary advances and loan instalments
 *   - DEDUCTIONS — other voluntary deductions
 *   - STATUTORY — PAYE / NSSF / LST, which follow gross rather than driving it
 *
 * Pure functions over already-calculated payroll snapshots. No Firestore,
 * no recomputation — this reads what was paid, it never re-derives it.
 */

import type { EmployeePayroll, DeductionItem, EarningsItem } from '../types/payroll.types';

/** Deduction types that represent money being recovered from the employee. */
const RECOVERY_TYPES: ReadonlyArray<DeductionItem['type']> = ['loan', 'advance', 'overpayment'];

export interface PayComponents {
  /** Contracted monthly basic before proration. The baseline. */
  basicRate: number;
  /** Basic actually earned this period (basicRate × prorationFactor). */
  basic: number;
  allowances: number;
  overtime: number;
  arrears: number;
  /** Bonus, commission and anything else not covered above. */
  otherEarnings: number;
  gross: number;
  statutory: number;
  /** Advance / loan / overpayment recoveries. */
  recoveries: number;
  /** Remaining voluntary deductions (SACCO, savings, penalties, …). */
  otherDeductions: number;
  net: number;
}

export interface MovementDriver {
  key:
    | 'basic_rate'
    | 'proration'
    | 'overtime'
    | 'arrears'
    | 'other_earnings'
    | 'allowances'
    | 'statutory'
    | 'recoveries'
    | 'other_deductions';
  label: string;
  /** Signed effect on NET pay. Positive means the employee received more. */
  amount: number;
}

export interface PayMovement {
  period: string;
  year: number;
  month: number;
  prorationFactor: number;
  components: PayComponents;
  /** Null for the first period in the series — nothing to compare against. */
  delta: PayComponents | null;
  /**
   * True when the contracted rate changed, independent of proration. This is
   * the exceptional event: a revision, a correction, or a historical
   * restatement. Everything else is normal operational variation.
   */
  basicRateChanged: boolean;
  /** Net-pay drivers, largest absolute effect first. Empty for the first period. */
  drivers: MovementDriver[];
}

function sumEarnings(earnings: EarningsItem[] | undefined, types: EarningsItem['type'][]): number {
  if (!earnings) return 0;
  return earnings.filter((e) => types.includes(e.type)).reduce((s, e) => s + (e.amount || 0), 0);
}

function sumDeductions(
  deductions: DeductionItem[] | undefined,
  predicate: (d: DeductionItem) => boolean
): number {
  if (!deductions) return 0;
  return deductions.filter(predicate).reduce((s, d) => s + (d.amount || 0), 0);
}

/**
 * Break a single payslip into its component parts.
 *
 * Reads the snapshot's own stored figures rather than recomputing, so the
 * decomposition always reflects what that payslip actually paid — including
 * for historical periods whose inputs have since changed.
 */
export function decomposePayroll(payroll: EmployeePayroll): PayComponents {
  const basic = payroll.basicSalary || 0;
  const factor = payroll.proration?.prorationFactor ?? 1;

  // Recover the contracted rate from the prorated figure. A part-month
  // payslip must not read as a pay cut. Guard against a zero factor (a
  // full month of unpaid leave) which would divide to Infinity.
  const basicRate = factor > 0 ? Math.round(basic / factor) : basic;

  const allowances = sumEarnings(payroll.earnings, ['allowance']);
  const overtime = sumEarnings(payroll.earnings, ['overtime']);
  const arrears = sumEarnings(payroll.earnings, ['arrears']);
  const otherEarnings = sumEarnings(payroll.earnings, ['bonus', 'commission', 'other']);

  const statutory = payroll.totalStatutoryDeductions || 0;
  const recoveries = sumDeductions(payroll.deductions, (d) => RECOVERY_TYPES.includes(d.type));
  const otherDeductions = sumDeductions(
    payroll.deductions,
    (d) => d.category !== 'statutory' && !RECOVERY_TYPES.includes(d.type)
  );

  return {
    basicRate,
    basic,
    allowances,
    overtime,
    arrears,
    otherEarnings,
    gross: payroll.grossPay || 0,
    statutory,
    recoveries,
    otherDeductions,
    net: payroll.netPay || 0,
  };
}

function diff(current: PayComponents, previous: PayComponents): PayComponents {
  return {
    basicRate: current.basicRate - previous.basicRate,
    basic: current.basic - previous.basic,
    allowances: current.allowances - previous.allowances,
    overtime: current.overtime - previous.overtime,
    arrears: current.arrears - previous.arrears,
    otherEarnings: current.otherEarnings - previous.otherEarnings,
    gross: current.gross - previous.gross,
    statutory: current.statutory - previous.statutory,
    recoveries: current.recoveries - previous.recoveries,
    otherDeductions: current.otherDeductions - previous.otherDeductions,
    net: current.net - previous.net,
  };
}

/**
 * Attribute a period's net-pay change to its drivers, largest first.
 *
 * Earnings lines push net up, deduction lines push it down, so deduction
 * deltas are negated — every driver reads as its signed effect on take-home
 * pay. Basic is split into rate (a revision) and proration (a part month)
 * because conflating them is exactly how a salary change hides.
 */
function buildDrivers(current: PayMovement['components'], previous: PayComponents): MovementDriver[] {
  const d = diff(current, previous);

  // Basic moved for two independent reasons; separate them. The rate effect
  // is what the change would have been at the current period's proration;
  // the remainder is attributable to the proration change itself.
  const rateEffect = d.basicRate;
  const prorationEffect = d.basic - d.basicRate;

  const drivers: MovementDriver[] = [
    { key: 'basic_rate', label: 'Basic salary revised', amount: rateEffect },
    { key: 'proration', label: 'Part-month proration', amount: prorationEffect },
    { key: 'allowances', label: 'Allowances', amount: d.allowances },
    { key: 'overtime', label: 'Overtime', amount: d.overtime },
    { key: 'arrears', label: 'Arrears', amount: d.arrears },
    { key: 'other_earnings', label: 'Bonus / commission', amount: d.otherEarnings },
    { key: 'statutory', label: 'Statutory deductions', amount: -d.statutory },
    { key: 'recoveries', label: 'Advance / loan recovery', amount: -d.recoveries },
    { key: 'other_deductions', label: 'Other deductions', amount: -d.otherDeductions },
  ];

  return drivers
    .filter((x) => Math.round(x.amount) !== 0)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

/**
 * Build a chronological movement series from an employee's payslips.
 *
 * Input order does not matter — payroll history is commonly fetched newest
 * first, and comparing against the wrong neighbour would invert every delta.
 */
export function buildMovementSeries(payrolls: EmployeePayroll[]): PayMovement[] {
  const sorted = [...payrolls].sort((a, b) => a.year - b.year || a.month - b.month);

  return sorted.map((payroll, i) => {
    const components = decomposePayroll(payroll);
    const previous = i > 0 ? decomposePayroll(sorted[i - 1]) : null;

    return {
      period: `${payroll.year}-${String(payroll.month).padStart(2, '0')}`,
      year: payroll.year,
      month: payroll.month,
      prorationFactor: payroll.proration?.prorationFactor ?? 1,
      components,
      delta: previous ? diff(components, previous) : null,
      basicRateChanged: previous ? components.basicRate !== previous.basicRate : false,
      drivers: previous ? buildDrivers(components, previous) : [],
    };
  });
}

/**
 * Periods where the contracted rate changed. These are the ones worth a
 * human look — each is a revision, a correction, or a restatement of a
 * period that was already paid.
 */
export function findRateChanges(series: PayMovement[]): Array<{
  period: string;
  from: number;
  to: number;
  change: number;
}> {
  const changes: Array<{ period: string; from: number; to: number; change: number }> = [];

  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1].components.basicRate;
    const curr = series[i].components.basicRate;
    if (prev !== curr) {
      changes.push({ period: series[i].period, from: prev, to: curr, change: curr - prev });
    }
  }

  return changes;
}
