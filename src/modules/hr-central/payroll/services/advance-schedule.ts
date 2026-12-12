/**
 * Salary-advance amortisation schedule (pure).
 *
 * Builds the month-by-month repayment calendar for a salary advance from
 * the data already stored on the `SalaryAdvance` record — no Firestore
 * reads, fully deterministic, so it is unit-testable and safe to call on
 * every render.
 *
 * The schedule blends the PLANNED installments (derived from
 * `recoveryStartMonth`, `repaymentMonths` and `monthlyDeduction`) with the
 * ACTUAL recoveries recorded in `recoveryHistory` as payroll runs are
 * paid. Past months show what was actually deducted; future months show
 * what is scheduled. The running balance follows actuals where present and
 * the plan thereafter, so Finance can read the expected completion month
 * straight off the table.
 */

import type { SalaryAdvance } from '../types/payroll-records.types';

export type AmortisationRowStatus = 'paid' | 'due' | 'scheduled';

export interface AmortisationRow {
  /** 1-based installment number across the schedule. */
  index: number;
  /** YYYY-MM. */
  month: string;
  /** Human label, e.g. "Jun 2026". */
  monthLabel: string;
  /** Balance at the start of this month. */
  openingBalance: number;
  /** Installment the plan expects this month. */
  plannedDeduction: number;
  /** Recovery actually recorded this month, or null if none yet. */
  actualDeduction: number | null;
  /** Balance after this month's effective deduction (actual if paid, else planned). */
  closingBalance: number;
  status: AmortisationRowStatus;
}

export interface AmortisationSchedule {
  rows: AmortisationRow[];
  principal: number;
  /** Sum of planned installments (should equal principal for a sound advance). */
  totalPlanned: number;
  /** Sum of recoveries actually recorded. */
  totalRecovered: number;
  /** Principal minus what has actually been recovered. */
  balanceRemaining: number;
  /** First scheduled recovery month (YYYY-MM), or '' if unknown. */
  startMonth: string;
  /** Month the balance is expected to reach zero (YYYY-MM), or '' if none. */
  expectedCompletionMonth: string;
}

const MONTH_RE = /^\d{4}-\d{2}$/;
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function isValidMonth(m: string | null | undefined): m is string {
  return !!m && MONTH_RE.test(m);
}

/** Add `n` months to a YYYY-MM string. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  // m is 1-based; convert to 0-based index arithmetic.
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}

/** "2026-06" -> "Jun 2026". Returns the input unchanged if malformed. */
export function formatMonthLabel(month: string): string {
  if (!isValidMonth(month)) return month;
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

function toMonthFromDate(value: unknown): string | undefined {
  if (!value) return undefined;
  const d =
    value instanceof Date
      ? value
      : typeof (value as { toDate?: () => Date }).toDate === 'function'
        ? (value as { toDate: () => Date }).toDate()
        : undefined;
  if (!d || isNaN(d.getTime())) return undefined;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function round(n: number): number {
  return Math.round(n);
}

/**
 * Build the amortisation schedule for an advance.
 *
 * @param advance      the salary-advance record
 * @param currentMonth YYYY-MM used to classify rows as paid/due/scheduled.
 *                     Defaults to the current calendar month. Injected in
 *                     tests for determinism.
 */
export function buildAmortisationSchedule(
  advance: Pick<
    SalaryAdvance,
    | 'amount'
    | 'repaymentMonths'
    | 'monthlyDeduction'
    | 'recoveryStartMonth'
    | 'recoveryHistory'
    | 'totalRecovered'
    | 'balanceRemaining'
    | 'disbursedAt'
  >,
  currentMonth?: string,
): AmortisationSchedule {
  const principal = Math.max(0, round(advance.amount || 0));
  const now =
    currentMonth && isValidMonth(currentMonth)
      ? currentMonth
      : (() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        })();

  // Resolve the start month: explicit recovery-start, else the month of
  // disbursement, else (last resort) the current month.
  const startMonth = isValidMonth(advance.recoveryStartMonth)
    ? advance.recoveryStartMonth
    : toMonthFromDate(advance.disbursedAt) || now;

  // Actual recoveries collapsed to one figure per month.
  const actualByMonth = new Map<string, number>();
  for (const entry of advance.recoveryHistory || []) {
    if (!isValidMonth(entry.month)) continue;
    actualByMonth.set(entry.month, round((actualByMonth.get(entry.month) || 0) + (entry.amount || 0)));
  }

  // Planned installments. Each month takes `monthlyDeduction` until the
  // principal is exhausted; the final installment carries any remainder so
  // the plan sums exactly to the principal (handles the ceil() rounding on
  // monthlyDeduction).
  const months = Math.max(0, Math.floor(advance.repaymentMonths || 0));
  const perMonth = round(advance.monthlyDeduction || 0);
  const plannedByMonth = new Map<string, number>();
  let remaining = principal;
  for (let i = 0; i < months && remaining > 0; i++) {
    const month = addMonths(startMonth, i);
    const planned = Math.min(perMonth > 0 ? perMonth : remaining, remaining);
    plannedByMonth.set(month, planned);
    remaining -= planned;
  }

  // Union of planned and actual months, in chronological order. Actuals
  // recorded outside the planned window still appear so the ledger is
  // complete.
  const allMonths = Array.from(new Set([...plannedByMonth.keys(), ...actualByMonth.keys()])).sort();

  const rows: AmortisationRow[] = [];
  let balance = principal;
  let totalPlanned = 0;
  let totalRecovered = 0;
  let expectedCompletionMonth = '';

  allMonths.forEach((month, i) => {
    const planned = plannedByMonth.get(month) ?? 0;
    const hasActual = actualByMonth.has(month);
    const actual = hasActual ? (actualByMonth.get(month) as number) : null;
    const opening = balance;
    // Effective movement: what really happened if recorded, else the plan.
    const effective = hasActual ? (actual as number) : planned;
    const closing = Math.max(0, round(opening - effective));

    let status: AmortisationRowStatus;
    if (hasActual) status = 'paid';
    else if (month < now) status = 'due';
    else status = 'scheduled';

    rows.push({
      index: i + 1,
      month,
      monthLabel: formatMonthLabel(month),
      openingBalance: opening,
      plannedDeduction: planned,
      actualDeduction: actual,
      closingBalance: closing,
      status,
    });

    totalPlanned += planned;
    if (actual != null) totalRecovered += actual;
    if (!expectedCompletionMonth && closing === 0) expectedCompletionMonth = month;
    balance = closing;
  });

  return {
    rows,
    principal,
    totalPlanned: round(totalPlanned),
    // Prefer the stored aggregate when present (authoritative), else derive.
    totalRecovered: round(advance.totalRecovered ?? totalRecovered),
    balanceRemaining: round(advance.balanceRemaining ?? Math.max(0, principal - totalRecovered)),
    startMonth,
    expectedCompletionMonth,
  };
}
