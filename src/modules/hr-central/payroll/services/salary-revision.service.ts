/**
 * Salary revisions and the arrears they generate.
 *
 * A raise awarded now but effective earlier does not rewrite the payslips
 * in between — those were paid at the old rate and PAYE was remitted on
 * that figure. The revision records the entitlement change, computes the
 * shortfall per period, and the gap is settled forward as `arrears`
 * earnings lines on the next payslip calculated.
 *
 * The SalaryRevision type, its Zod schema and the `arrears` earnings type
 * all pre-dated this service — the model was specified and never wired up.
 * This connects it.
 *
 * NOTE ON SCOPE: applying a revision does NOT change the employee's current
 * pay. Salary lives in `employee_pay/{employeeId}` (services/employeePay.ts) and is set through
 * the employee form or the promotion dialog. A revision explains and
 * settles the retroactive portion; it is not yet the system of record for
 * what someone earns. Making it so is the effective-dated-compensation work
 * this is a step toward.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  Timestamp,
} from 'firebase/firestore';

import { db } from '../../../../shared/services/firebase/firestore';
import { setDoc, updateDoc } from '@/shared/services/firebase/firestore-writes';
import { withTimeout } from '@/shared/utils/withTimeout';

import type { SalaryRevision, CreateSalaryRevisionInput } from '../types/payroll.types';
import { getPayrollHistory } from './payroll-queries';
import { computeArrears } from '../utils/arrears';

const REVISION_COLLECTION = 'salaryRevisions';

function generateId(): string {
  return doc(collection(db, '_')).id;
}

function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  const v = value as { toDate?: () => Date; seconds?: number } | undefined;
  if (v && typeof v.toDate === 'function') return v.toDate();
  if (v && typeof v.seconds === 'number') return new Date(v.seconds * 1000);
  return new Date();
}

function hydrate(id: string, data: Record<string, unknown>): SalaryRevision {
  return {
    ...(data as unknown as SalaryRevision),
    id,
    effectiveDate: toDate(data.effectiveDate),
    approvedAt: toDate(data.approvedAt),
    createdAt: toDate(data.createdAt),
    updatedAt: data.updatedAt ? toDate(data.updatedAt) : undefined,
  };
}

/**
 * The last period a revision can claim arrears for.
 *
 * Arrears cover periods already PAID at the old rate. The current month is
 * excluded because it has not been paid yet — it will simply be calculated
 * at the new rate, and claiming arrears for it as well would pay the uplift
 * twice.
 */
function defaultCutOff(now = new Date()): { year: number; month: number } {
  const y = now.getFullYear();
  const m = now.getMonth() + 1; // 1-based current month
  return m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
}

export interface CreateSalaryRevisionOptions {
  /** Override the last period arrears are claimed for. */
  upTo?: { year: number; month: number };
  /** Current basic, when the caller already knows it. Otherwise inferred. */
  previousBasicSalary?: number;
  /**
   * Explicit per-period arrears, bypassing computation entirely.
   *
   * Needed whenever the stored payslips are not a faithful record of what
   * was PAID, and there are two live reasons for that:
   *
   *  1. Periods predating the system. Promotions here have effective dates
   *     earlier than the first stored payslip (payroll ran manually before
   *     June 2026), so there is nothing to compute against.
   *
   *  2. Periods that were restated. Feb–May 2026 currently carry the NEW
   *     rate because they were regenerated after the salary was edited,
   *     even though they were PAID at the old one. Computing against them
   *     sees no shortfall and silently returns almost nothing — verified:
   *     793,886 against live data where 3,969,430 is owed.
   *
   * Supplying the amounts explicitly settles the money correctly now and
   * leaves restating those payslips as separate records hygiene.
   */
  manualPeriods?: Array<{ period: string; amount: number }>;
}

/**
 * Create a salary revision and compute the arrears it owes.
 *
 * Arrears are computed once, here, and frozen onto the record.
 */
export async function createSalaryRevision(
  input: CreateSalaryRevisionInput,
  approvedBy: string,
  options: CreateSalaryRevisionOptions = {}
): Promise<SalaryRevision> {
  if (!input.employeeId) throw new Error('employeeId is required');
  if (!(input.effectiveDate instanceof Date) || isNaN(input.effectiveDate.getTime())) {
    throw new Error('A valid effectiveDate is required');
  }
  if (!(input.newBasicSalary > 0)) {
    throw new Error('newBasicSalary must be greater than zero');
  }

  const payrolls = await getPayrollHistory(input.employeeId, { limitCount: 36 });
  const upTo = options.upTo ?? defaultCutOff();

  const manual = options.manualPeriods?.filter((p) => p.amount > 0);

  const computation = manual?.length
    ? {
        periods: manual.map((p) => ({
          period: p.period,
          year: Number(p.period.slice(0, 4)),
          month: Number(p.period.slice(5, 7)),
          paidRate: 0,
          entitledRate: input.newBasicSalary,
          factor: 1,
          amount: Math.round(p.amount),
          source: 'payslip' as const,
        })),
        gaps: [],
        totalAmount: manual.reduce((s, p) => s + Math.round(p.amount), 0),
        monthsCovered: manual.length,
      }
    : computeArrears({
        newBasicSalary: input.newBasicSalary,
        effectiveDate: input.effectiveDate,
        payrolls,
        upTo,
      });

  // The rate most recently paid, used as the "previous" figure on the record.
  // Falls back to the caller's value, then to the new rate (no arrears case).
  const latest = [...payrolls].sort((a, b) => b.year - a.year || b.month - a.month)[0];
  const previousBasicSalary =
    options.previousBasicSalary ??
    (latest ? Math.round(latest.basicSalary / (latest.proration?.prorationFactor || 1)) : input.newBasicSalary);

  const id = generateId();
  const now = new Date();

  const revision: SalaryRevision = {
    id,
    employeeId: input.employeeId,
    effectiveDate: input.effectiveDate,
    previousBasicSalary,
    newBasicSalary: input.newBasicSalary,
    previousAllowances: [],
    newAllowances: input.newAllowances ?? [],
    retroactiveMonths: computation.monthsCovered,
    retroactiveAmount: computation.totalAmount,
    arrearsPeriods: computation.periods.map((p) => ({ period: p.period, amount: p.amount })),
    arrearsGaps: computation.gaps.map((g) => g.period),
    reason: input.reason,
    approvedBy,
    approvedAt: now,
    status: 'pending',
    createdAt: now,
  };

  await setDoc(doc(db, REVISION_COLLECTION, id), {
    ...revision,
    effectiveDate: Timestamp.fromDate(revision.effectiveDate),
    approvedAt: Timestamp.fromDate(revision.approvedAt),
    createdAt: Timestamp.fromDate(revision.createdAt),
  });

  return revision;
}

export async function getSalaryRevision(id: string): Promise<SalaryRevision | null> {
  const snap = await withTimeout(getDoc(doc(db, REVISION_COLLECTION, id)), 'Load');
  if (!snap.exists()) return null;
  return hydrate(snap.id, snap.data());
}

export async function listSalaryRevisions(
  employeeId: string,
  status?: SalaryRevision['status']
): Promise<SalaryRevision[]> {
  const constraints = [where('employeeId', '==', employeeId)];
  if (status) constraints.push(where('status', '==', status));

  const snap = await withTimeout(
    getDocs(query(collection(db, REVISION_COLLECTION), ...constraints, orderBy('effectiveDate', 'desc'))),
    'Load'
  );
  return snap.docs.map((d) => hydrate(d.id, d.data()));
}

/**
 * Revisions whose arrears belong on the payslip for this period.
 *
 * Includes revisions already applied TO THIS PERIOD, not just pending ones.
 * That is what makes recalculation stable: regenerating a payslip must
 * reproduce the arrears lines it already carried, rather than dropping them
 * because they are marked applied. A revision applied to a DIFFERENT period
 * is excluded, so the same arrears can never be paid twice.
 */
export async function getRevisionsForPeriod(
  employeeId: string,
  year: number,
  month: number
): Promise<SalaryRevision[]> {
  const period = `${year}-${String(month).padStart(2, '0')}`;
  const all = await listSalaryRevisions(employeeId);

  return all.filter((r) => {
    if (r.status === 'cancelled') return false;
    if (r.retroactiveAmount <= 0) return false;
    if (r.status === 'pending') return true;
    return r.appliedToPayrollPeriod === period;
  });
}

/**
 * Mark a revision settled by a specific payslip. Idempotent — re-applying
 * to the same period is a no-op rather than an error, so recalculation is
 * safe.
 */
export async function markRevisionApplied(
  revisionId: string,
  period: string,
  payrollId: string
): Promise<void> {
  const existing = await getSalaryRevision(revisionId);
  if (!existing) return;
  if (existing.status === 'applied' && existing.appliedToPayrollPeriod === period) return;
  if (existing.status === 'cancelled') return;

  await updateDoc(doc(db, REVISION_COLLECTION, revisionId), {
    status: 'applied',
    appliedToPayrollPeriod: period,
    appliedToPayrollId: payrollId,
    updatedAt: Timestamp.now(),
  });
}

export async function cancelSalaryRevision(revisionId: string, reason: string): Promise<void> {
  if (!reason || !reason.trim()) {
    throw new Error('A reason is required to cancel a salary revision.');
  }
  const existing = await getSalaryRevision(revisionId);
  if (!existing) throw new Error('Salary revision not found');
  if (existing.status === 'applied') {
    throw new Error(
      'This revision has already been settled on a payslip. Reverse or adjust that payslip instead of cancelling the revision.'
    );
  }

  await updateDoc(doc(db, REVISION_COLLECTION, revisionId), {
    status: 'cancelled',
    cancelledReason: reason.trim(),
    updatedAt: Timestamp.now(),
  });
}

/**
 * Preview arrears without creating anything — for a confirmation dialog.
 */
export async function previewArrears(
  employeeId: string,
  newBasicSalary: number,
  effectiveDate: Date,
  upTo?: { year: number; month: number }
) {
  const payrolls = await getPayrollHistory(employeeId, { limitCount: 36 });
  return computeArrears({
    newBasicSalary,
    effectiveDate,
    payrolls,
    upTo: upTo ?? defaultCutOff(),
  });
}
