/**
 * Reads and writes of `employee_pay/{employeeId}` (see employeePay.ts).
 * Only HR, finance and the group can read it; a caller without that access
 * gets a permission error, which the readers here turn into "no pay known".
 */

import { collection, doc, getDoc, getDocs, Timestamp } from 'firebase/firestore';

import { db } from '@/shared/services/firebase/firestore';
import { setDoc } from '@/shared/services/firebase/firestore-writes';
import { withTimeout } from '@/shared/utils/withTimeout';

import { EMPLOYEE_PAY_COLLECTION, normalisePay, payOf, type EmployeePay, type PayAmounts } from './employeePay';

/** One person's pay record, or null when there is none (or the caller may not read it). */
export async function getEmployeePayRecord(employeeId: string): Promise<PayAmounts | null> {
  try {
    const snap = await withTimeout(getDoc(doc(db, EMPLOYEE_PAY_COLLECTION, employeeId)), 'Load pay');
    return snap.exists() ? (snap.data() as PayAmounts) : null;
  } catch {
    return null;
  }
}

/** One person's pay: the pay record, else the legacy fields on the employee. */
export async function getEmployeePay(
  employeeId: string,
  employee?: { customFields?: Record<string, unknown> } | null,
): Promise<EmployeePay> {
  return payOf(await getEmployeePayRecord(employeeId), employee);
}

/** Every pay record by employee id. Empty when the caller may not read pay. */
export async function listEmployeePayRecords(): Promise<Map<string, PayAmounts>> {
  try {
    const snap = await withTimeout(getDocs(collection(db, EMPLOYEE_PAY_COLLECTION)), 'Load pay');
    return new Map(snap.docs.map((d) => [d.id, d.data() as PayAmounts]));
  } catch {
    return new Map();
  }
}

/**
 * Set a person's pay from the employee form. Gross is recomputed. A change of
 * basic pay is audited on the employee under `customFields.basicSalary`, the
 * key the lifecycle callable and the profile's history already use, so
 * "what was this person paid on date X" keeps one answer.
 */
export async function saveEmployeePay(
  employeeId: string,
  input: PayAmounts,
  updatedBy: string,
  previous?: EmployeePay | null,
): Promise<EmployeePay> {
  const pay = normalisePay(input);
  const now = Timestamp.now();
  await setDoc(doc(db, EMPLOYEE_PAY_COLLECTION, employeeId), { ...pay, employeeId, updatedAt: now, updatedBy });
  if (previous && previous.basicSalary !== pay.basicSalary) {
    const auditDoc = doc(collection(db, 'employees', employeeId, 'audit'));
    try {
      await setDoc(auditDoc, {
        id: auditDoc.id,
        action: 'updated',
        field: 'customFields.basicSalary',
        oldValue: previous.basicSalary,
        newValue: pay.basicSalary,
        changedBy: updatedBy,
        changedAt: now,
      });
    } catch (error) {
      console.warn('Failed to audit the pay change:', error);
    }
  }
  return pay;
}
