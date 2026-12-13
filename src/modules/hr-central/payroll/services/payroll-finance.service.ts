/**
 * Payroll to finance (docs/HR_PORT.md, PR 3).
 *
 * Payment methods, the batch hand-off, consultant fees and remittances are
 * written by two callables (functions/src/hr-central/payroll-finance.js);
 * nothing here writes them directly. The one client write is the reconcile
 * step, which finalises a batch once finance has paid every payable, with
 * the same recovery logic the manual completion uses.
 */

import { collection, doc, getDocs, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';

import { db } from '../../../../shared/services/firebase/firestore';
import { updateDoc, writeBatch } from '@/shared/services/firebase/firestore-writes';
import { withTimeout } from '@/shared/utils/withTimeout';

import type { PayrollBatch } from '../types/payroll-batch.types';
import { getBatch, getBatchPayrolls } from './payroll-batch.service';
import { applyRecoveriesForPayroll } from './payroll-calculator.service';
import type { PayeePaymentMethod, PaymentMethodChannel, VerificationMethod } from '../utils/payeeMethods';

const METHODS_COLLECTION = 'payeePaymentMethods';
const REMITTANCE_COLLECTION = 'payrollRemittances';
const BATCH_COLLECTION = 'payrollBatches';
const PAYROLL_COLLECTION = 'payroll';
const EXPENDITURE_QUEUE_COLLECTION = 'expenditure_queue';

const functions = () => getFunctions(undefined, 'europe-west1');

async function call<T>(name: string, data: Record<string, unknown>): Promise<T> {
  const fn = httpsCallable<Record<string, unknown>, T>(functions(), name);
  return (await withTimeout(fn(data), 'Save')).data;
}

// ── payment methods ────────────────────────────────────────────

export interface AddPaymentMethodInput {
  employeeId: string;
  channel: PaymentMethodChannel;
  bank?: { bankName: string; bankCode?: string; accountNumber: string; accountName?: string };
  momo?: { msisdn: string; network: string; registeredName?: string };
  label?: string;
}

export const addPaymentMethod = (input: AddPaymentMethodInput) =>
  call<{ methodId: string; status: string; outcome: 'created' | 'reopened' }>('payeePaymentMethodAction', { action: 'add', ...input });

export const verifyPaymentMethod = (input: { methodId: string; method: VerificationMethod; evidence: string; makeDefault?: boolean }) =>
  call<{ methodId: string; status: string; isDefault: boolean }>('payeePaymentMethodAction', { action: 'verify', ...input });

export const retirePaymentMethod = (methodId: string, reason: string) =>
  call<{ methodId: string }>('payeePaymentMethodAction', { action: 'retire', methodId, reason });

export const setDefaultPaymentMethod = (methodId: string) =>
  call<{ methodId: string }>('payeePaymentMethodAction', { action: 'setDefault', methodId });

/** Live list of one person's payment methods. Returns the unsubscribe. */
export function subscribeToPaymentMethods(
  employeeId: string,
  onData: (methods: PayeePaymentMethod[]) => void,
  onError: (err: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, METHODS_COLLECTION), where('employeeId', '==', employeeId)),
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as Omit<PayeePaymentMethod, 'id'>), id: d.id }))),
    onError,
  );
}

// ── batch hand-off ─────────────────────────────────────────────

export interface QueueDisbursementsResult {
  batchId: string;
  companyId: string;
  queuedIds: string[];
  counts: { queued: number; already_queued: number; zero_net: number; not_host: number; missing: number; unverified: number };
}

/** Send an approved batch to finance: one pending payable per payslip. Safe to repeat. */
export const queueBatchDisbursements = (batchId: string) =>
  call<QueueDisbursementsResult>('payrollFinanceAction', { action: 'queueDisbursements', batchId });

export interface DisbursementStatusSummary {
  batchId: string;
  companyId: string;
  total: number;
  byStatus: Record<string, number>;
  settledCount: number;
  settledAmount: number;
  allSettled: boolean;
}

/** Where finance has got to with a batch's payables. */
export async function getBatchDisbursementStatus(batch: PayrollBatch): Promise<DisbursementStatusSummary> {
  const snap = await withTimeout(
    getDocs(query(
      collection(db, 'companies', batch.subsidiaryId, EXPENDITURE_QUEUE_COLLECTION),
      where('payrollBatchId', '==', batch.id),
    )),
    'Load',
  );
  const byStatus: Record<string, number> = {};
  let settledCount = 0;
  let settledAmount = 0;
  for (const d of snap.docs) {
    const item = d.data() as { status?: string; amount?: number };
    const status = item.status || 'pending';
    byStatus[status] = (byStatus[status] || 0) + 1;
    if (status === 'paid') {
      settledCount += 1;
      settledAmount += item.amount ?? 0;
    }
  }
  return {
    batchId: batch.id,
    companyId: batch.subsidiaryId,
    total: snap.size,
    byStatus,
    settledCount,
    settledAmount,
    allSettled: snap.size > 0 && settledCount === snap.size,
  };
}

/**
 * Bring a batch in line with what finance has paid. Once every payable is
 * paid the batch and its payslips become paid and the loan and advance
 * recoveries fire (once per payslip); until then only the paid and pending
 * amounts move.
 */
export async function reconcileBatchDisbursements(
  batchId: string,
  performedBy: string,
  performedByName = '',
): Promise<PayrollBatch> {
  const batch = await getBatch(batchId);
  if (!batch) throw new Error('Batch not found');
  const summary = await getBatchDisbursementStatus(batch);
  const now = Timestamp.now();

  const updates: Record<string, unknown> = {
    paidAmount: summary.settledAmount,
    pendingAmount: Math.max(0, batch.totalNetPay - summary.settledAmount),
    paymentStatus: summary.allSettled ? 'complete' : summary.settledAmount > 0 ? 'partial' : 'pending',
    updatedBy: performedBy,
    updatedAt: now,
    version: batch.version + 1,
  };

  if (summary.allSettled && batch.status === 'processing_payment') {
    updates.status = 'paid';
    updates.statusHistory = [
      ...batch.statusHistory.map((h) => ({
        ...h,
        timestamp: h.timestamp instanceof Date ? Timestamp.fromDate(h.timestamp) : h.timestamp,
      })),
      { status: 'paid', timestamp: now, userId: performedBy, userName: performedByName, notes: 'Every payment is paid' },
    ];
    const fbatch = writeBatch(db);
    for (const payrollId of batch.payrollIds) {
      fbatch.update(doc(db, PAYROLL_COLLECTION, payrollId), { status: 'paid', updatedAt: now });
    }
    await withTimeout(fbatch.commit(), 'Finalise batch');
    for (const payroll of await getBatchPayrolls(batchId)) {
      await applyRecoveriesForPayroll(payroll);
    }
  }

  await updateDoc(doc(db, BATCH_COLLECTION, batchId), updates);
  return (await getBatch(batchId)) as PayrollBatch;
}

// ── consultant fees ────────────────────────────────────────────

/** Withholding on resident consultancy fees, as the server applies it. */
export const CONSULTANT_WHT_RATE_PERCENT = 6;

export interface ConsultantFeesResult {
  period: string;
  created: Array<{ employeeId: string; expenditureId: string; companyId: string }>;
  existing: Array<{ employeeId: string; expenditureId: string; companyId: string }>;
  skipped: Array<{ employeeId: string; code: string; reason: string }>;
}

/** Raise each consultant's fee for a month as a payable. Safe to repeat. */
export const generateConsultantFees = (year: number, month: number, subsidiaryId?: string | null) =>
  call<ConsultantFeesResult>('payrollFinanceAction', {
    action: 'generateConsultantFees', year, month, ...(subsidiaryId ? { subsidiaryId } : {}),
  });

// ── remittances ────────────────────────────────────────────────

export const REMITTANCE_TAX_TYPES = ['paye', 'nssf', 'lst'] as const;
export type RemittanceTaxType = (typeof REMITTANCE_TAX_TYPES)[number];

export const REMITTANCE_TAX_LABELS: Record<RemittanceTaxType, string> = {
  paye: 'PAYE (URA)',
  nssf: 'NSSF',
  lst: 'LST',
};

export interface PayrollRemittance {
  id: string;
  subsidiaryId: string;
  period: string;
  taxType: RemittanceTaxType;
  amount: number;
  reference: string;
  paidAt: Timestamp | Date;
  batchId?: string | null;
  createdBy: string;
  createdByName?: string | null;
}

export interface RecordRemittanceInput {
  subsidiaryId: string;
  /** YYYY-MM */
  period: string;
  taxType: RemittanceTaxType;
  amount: number;
  /** YYYY-MM-DD */
  paidAt: string;
  reference: string;
  batchId?: string;
}

export const recordRemittance = (input: RecordRemittanceInput) =>
  call<{ remittanceId: string }>('payrollFinanceAction', { action: 'recordRemittance', ...input });

export async function listRemittances(subsidiaryId: string, period: string): Promise<PayrollRemittance[]> {
  const snap = await withTimeout(
    getDocs(query(
      collection(db, REMITTANCE_COLLECTION),
      where('subsidiaryId', '==', subsidiaryId),
      where('period', '==', period),
    )),
    'Load',
  );
  return snap.docs
    .map((d) => ({ ...(d.data() as Omit<PayrollRemittance, 'id'>), id: d.id }))
    .sort((a, b) => REMITTANCE_TAX_TYPES.indexOf(a.taxType) - REMITTANCE_TAX_TYPES.indexOf(b.taxType));
}
