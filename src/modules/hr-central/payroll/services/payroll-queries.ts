/**
 * Read-only payroll queries.
 *
 * Extracted from payroll-calculator.service purely to break an import
 * cycle: the calculator needs salary revisions (to settle arrears on a
 * payslip) and the revision service needs payroll history (to compute what
 * those arrears are). Both sit downstream of this module instead of
 * pointing at each other.
 *
 * payroll-calculator.service re-exports `getPayrollHistory` so existing
 * importers keep working unchanged.
 */

import {
  collection,
  doc,
  getDocs,
  limit as firestoreLimit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';

import { db } from '../../../../shared/services/firebase/firestore';
import { withTimeout } from '@/shared/utils/withTimeout';
import type { EmployeePayroll } from '../types/payroll.types';

const PAYROLL_COLLECTION = 'payroll';

/**
 * Get payroll history for an employee, newest first.
 *
 * Callers that compare periods against each other must sort — see
 * buildMovementSeries, which does so precisely because this returns
 * descending order.
 */
export async function getPayrollHistory(
  employeeId: string,
  options?: {
    year?: number;
    limitCount?: number;
  }
): Promise<EmployeePayroll[]> {
  let q;

  if (options?.year) {
    q = query(
      collection(db, PAYROLL_COLLECTION),
      where('employeeId', '==', employeeId),
      where('year', '==', options.year),
      orderBy('month', 'desc')
    );
  } else {
    q = query(
      collection(db, PAYROLL_COLLECTION),
      where('employeeId', '==', employeeId),
      orderBy('year', 'desc'),
      orderBy('month', 'desc'),
      firestoreLimit(options?.limitCount || 24)
    );
  }

  const snapshot = await withTimeout(getDocs(q), 'Load');
  return snapshot.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      ...data,
      periodStart: data.periodStart?.toDate?.() || data.periodStart,
      periodEnd: data.periodEnd?.toDate?.() || data.periodEnd,
      paymentDate: data.paymentDate?.toDate?.() || data.paymentDate,
      calculatedAt: data.calculatedAt?.toDate?.() || data.calculatedAt,
      createdAt: data.createdAt?.toDate?.() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.() || data.updatedAt,
    };
  }) as EmployeePayroll[];
}

// Keep the doc-ref helper colocated so callers don't re-derive the path.
export function payrollDocRef(payrollId: string) {
  return doc(db, PAYROLL_COLLECTION, payrollId);
}
