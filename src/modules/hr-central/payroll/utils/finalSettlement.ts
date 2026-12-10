/**
 * Final settlement — what a leaver is owed, and what they still owe.
 *
 * Two things happen on a last payslip that never happen on any other:
 *
 *   1. Accrued-but-untaken leave is PAID OUT. There is no next month to
 *      take it in.
 *   2. Outstanding advances and loans stop being instalments. There is no
 *      next payslip to deduct the rest from, so the whole balance falls
 *      due now;
 *      otherwise advance balances walk out of the door one leaver at a time.
 *
 * Both are pure functions here. No Firestore, no dates-from-now, so the
 * arithmetic is testable and a settlement can be previewed on screen
 * before anyone commits to paying it.
 *
 * ── ENCASHMENT DAYS ARE AN INPUT, DELIBERATELY ───────────────────────
 * This module will NOT read a leave balance and quietly encash whatever
 * it finds. Verified against production 2026-08-15: the `leave_balances`
 * collection is EMPTY for all 17 employees, `employee.leaveBalance.annual`
 * is 0 for all 17, and `encashable` is only ever written as 0.
 * `processMonthlyAccrual` exists but has zero callers, so accrual has
 * never run.
 *
 * A function that read those fields would return 0 days for every leaver
 * and look exactly like a working feature. So days come in as an explicit
 * figure, and `describeLeaveDaysSource` makes "nobody told us" a REPORTABLE
 * state rather than a silent zero. Same reasoning as `manualPeriods` in
 * the arrears engine: guessing what someone is owed is how they get
 * underpaid quietly.
 */
import { formatMoney } from '@/shared/utils/money';
import { FUNCTIONAL_CURRENCY } from '@/shared/constants/functionalCurrency';

/** Where the encashable-days figure came from. */
export type LeaveDaysSource =
  /** A human entered the days for this settlement. */
  | 'manual'
  /** Read from a maintained leave balance. Not reachable until accrual runs. */
  | 'balance'
  /** No figure available — must be surfaced, never treated as zero. */
  | 'unavailable';

export interface LeaveEncashmentInput {
  /** Encashable days. Fractions allowed (half-days are real). */
  days: number | null | undefined;
  /** Monthly basic salary — the encashment base. */
  basicSalary: number;
  /**
   * Days the employee is actually scheduled to work in the settlement
   * month, from their own schedule (about 22 on a five-day week, about 26 on
   * a six-day week with half days). Chosen over a flat ÷26 or ÷calendar-days so the
   * day rate reflects the days that person was contracted to work.
   */
  scheduledWorkingDays: number;
  source?: LeaveDaysSource;
}

export interface LeaveEncashment {
  days: number;
  dailyRate: number;
  amount: number;
  scheduledWorkingDays: number;
  source: LeaveDaysSource;
  /** Human-readable basis, shown on the payslip and the settlement panel. */
  basis: string;
}

/** Round to whole currency units (the functional currency has no minor unit in practice). */
function round(n: number): number {
  return Math.round(n);
}

/**
 * Value accrued-but-untaken leave at the employee's own daily rate.
 *
 * Returns a zero-amount result with `source: 'unavailable'` when no days
 * figure was supplied — the caller must render that as "not provided",
 * NOT as "nothing owed".
 */
export function computeLeaveEncashment(input: LeaveEncashmentInput): LeaveEncashment {
  const scheduledWorkingDays =
    Number.isFinite(input.scheduledWorkingDays) && input.scheduledWorkingDays > 0
      ? input.scheduledWorkingDays
      : 0;

  const hasDays = typeof input.days === 'number' && Number.isFinite(input.days);
  const days = hasDays ? Math.max(0, input.days as number) : 0;
  const source: LeaveDaysSource = hasDays ? input.source ?? 'manual' : 'unavailable';

  // A zero divisor would produce Infinity and a payslip with a nonsense
  // number on it. Refuse to guess a schedule.
  if (scheduledWorkingDays <= 0 || !(input.basicSalary > 0)) {
    return {
      days,
      dailyRate: 0,
      amount: 0,
      scheduledWorkingDays,
      source: hasDays ? source : 'unavailable',
      basis: 'Daily rate unavailable — no working-day schedule or basic salary on record',
    };
  }

  const dailyRate = input.basicSalary / scheduledWorkingDays;

  return {
    days,
    dailyRate: round(dailyRate),
    amount: round(dailyRate * days),
    scheduledWorkingDays,
    source,
    basis: `${formatDays(days)} × basic ÷ ${scheduledWorkingDays} scheduled working days`,
  };
}

function formatDays(days: number): string {
  const label = Number.isInteger(days) ? String(days) : days.toFixed(1);
  return `${label} ${days === 1 ? 'day' : 'days'}`;
}

/** True when the settlement needs a human to supply the leave days. */
export function isLeaveDaysMissing(encashment: LeaveEncashment): boolean {
  return encashment.source === 'unavailable';
}

export function describeLeaveDaysSource(source: LeaveDaysSource): string {
  switch (source) {
    case 'manual':
      return 'Days entered by HR for this settlement';
    case 'balance':
      return 'Days read from the maintained leave balance';
    case 'unavailable':
      return 'No leave balance on record and no days entered — leave has NOT been encashed';
  }
}

// ============================================================================
// Recoveries
// ============================================================================

export interface RecoverableBalance {
  /** Document id of the advance / loan / deduction being recovered. */
  id: string;
  /** Deduction type as it will appear on the payslip. */
  type: 'advance' | 'loan' | 'other';
  description: string;
  /** Everything still owed, not this month's instalment. */
  balanceRemaining: number;
  /** What a normal month would have taken. Kept for reporting the delta. */
  instalment: number;
}

export interface ExitRecoveryLine extends RecoverableBalance {
  /** Amount actually recovered on the final payslip. */
  recovered: number;
  /** Balance still owed after this payslip. Zero when fully cleared. */
  residual: number;
}

export interface ExitRecoveries {
  lines: ExitRecoveryLine[];
  totalOutstanding: number;
  totalRecovered: number;
  /** Sum of residuals — a real debt someone has to chase, not a rounding. */
  totalResidual: number;
  /** True when pay ran out before the balances did. */
  capped: boolean;
}

/**
 * Accelerate every outstanding balance onto the final payslip, without
 * driving net pay below zero.
 *
 * `availableForRecovery` is what is left after statutory deductions and
 * every non-recovery deduction — i.e. the most that can be taken without
 * the employee owing money back on their own payslip.
 *
 * When there is not enough to clear everything, balances are settled in
 * the order given and the remainder is REPORTED as residual. Greedy in a
 * stable order beats pro-rata here: part-settling five debts leaves five
 * open balances to chase, where clearing three and reporting two leaves a
 * shorter, truer list. The residual is never silently written off — an
 * advance that quietly disappears is indistinguishable from one that was
 * repaid.
 */
export function computeExitRecoveries(
  balances: RecoverableBalance[],
  availableForRecovery: number,
): ExitRecoveries {
  let remaining = Math.max(0, availableForRecovery);
  const lines: ExitRecoveryLine[] = [];

  for (const balance of balances) {
    const outstanding = Math.max(0, round(balance.balanceRemaining));
    const recovered = Math.min(outstanding, remaining);
    remaining -= recovered;
    lines.push({
      ...balance,
      balanceRemaining: outstanding,
      recovered: round(recovered),
      residual: round(outstanding - recovered),
    });
  }

  const totalOutstanding = lines.reduce((sum, l) => sum + l.balanceRemaining, 0);
  const totalRecovered = lines.reduce((sum, l) => sum + l.recovered, 0);
  const totalResidual = lines.reduce((sum, l) => sum + l.residual, 0);

  return {
    lines,
    totalOutstanding: round(totalOutstanding),
    totalRecovered: round(totalRecovered),
    totalResidual: round(totalResidual),
    capped: totalResidual > 0,
  };
}

// ============================================================================
// Settlement summary
// ============================================================================

export interface FinalSettlementSummary {
  leaveEncashment: LeaveEncashment;
  recoveries: ExitRecoveries;
  /** Warnings a human must read before approving the batch. */
  warnings: string[];
}

/**
 * Assemble the settlement and, crucially, say what is wrong with it.
 *
 * The warnings are the point. A final payslip that is quietly missing
 * leave encashment looks identical to one where none was owed, and a
 * residual advance balance looks identical to a repaid one.
 */
export function summariseFinalSettlement(
  leaveEncashment: LeaveEncashment,
  recoveries: ExitRecoveries,
): FinalSettlementSummary {
  const warnings: string[] = [];

  if (isLeaveDaysMissing(leaveEncashment)) {
    warnings.push(
      'Leave encashment has NOT been paid: no leave balance on record and no days entered. ' +
        'Enter the encashable days on the final settlement before approving, or confirm none are owed.',
    );
  } else if (leaveEncashment.days > 0 && leaveEncashment.amount === 0) {
    warnings.push(
      `Leave encashment computed to zero for ${formatDays(leaveEncashment.days)} — ` +
        'the daily rate could not be derived (missing basic salary or work schedule).',
    );
  }

  if (recoveries.capped) {
    const unpaid = recoveries.lines.filter((l) => l.residual > 0);
    warnings.push(
      `Final pay did not cover ${unpaid.length} outstanding ` +
        `${unpaid.length === 1 ? 'balance' : 'balances'}: ` +
        `${formatMoney(recoveries.totalResidual, FUNCTIONAL_CURRENCY)} remains owed ` +
        `(${unpaid.map((l) => l.description).join(', ')}). This is a debt to recover separately.`,
    );
  }

  return { leaveEncashment, recoveries, warnings };
}
