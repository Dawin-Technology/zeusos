/**
 * Firestore rules — employees and leave (docs/HR_PORT.md).
 *
 * HR is a parent-org shared service: parent-org staff create and edit an
 * employee record, a brand member reads the roster and writes none of it. A
 * person's standing (status, service history, why they left) moves through
 * the lifecycle callable only, so no client changes those fields, not even
 * an admin. Leave is HR's: a brand member reads the policies and the public
 * holidays and nothing else.
 *
 * Requires the Firestore emulator (port 8080). Run:
 *   npm run test:rules:emulated
 */

import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { bootstrap, teardown, seedFixtures, PARENT_ADMIN_UID, SUBSIDIARY_USER_UID } from './setup';

let env: RulesTestEnvironment;

const LEAVE_HR_ONLY = [
  'leave_requests',
  'leave_balances',
  'leave_balance_history',
  'leave_approvals',
  'leave_delegation',
  'team_calendar',
] as const;
const CALLABLE_ONLY = ['payeePaymentMethods', 'payrollRemittances'] as const;
const LEAVE_OPEN_READ = ['leave_policies', 'public_holidays'] as const;
const PAYROLL = [
  'attendance',
  'salaryAdvances',
  'overtime',
  'employeeDeductions',
  'payrollBatches',
  'monthlyPayrollRuns',
  'payroll',
  'payroll_ytd',
  'loan_recoveries',
  'payrollTaxConfig',
  'salaryRevisions',
] as const;

beforeAll(async () => {
  env = await bootstrap();
  await seedFixtures(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'employees', 'emp-hr-1'), {
      firstName: 'Ada',
      lastName: 'Okello',
      subsidiaryId: 'labyrinth',
      employmentStatus: 'active',
      employmentPeriods: [{ startDate: '2025-01-06' }],
    });
    await setDoc(doc(db, 'employees', 'emp-hr-1', 'audit', 'a1'), { action: 'created' });
    await setDoc(doc(db, 'employees', 'emp-legacy'), { firstName: 'Old', customFields: { basicSalary: 1000, nssfNumber: 'N1' } });
    await setDoc(doc(db, 'employee_pay', 'emp-hr-1'), { employeeId: 'emp-hr-1', basicSalary: 2000000, grossSalary: 2000000, currency: 'UGX' });
    for (const name of [...LEAVE_HR_ONLY, ...LEAVE_OPEN_READ, ...PAYROLL, ...CALLABLE_ONLY]) {
      await setDoc(doc(db, name, 'seed'), { employeeId: 'emp-hr-1', status: 'pending_approval' });
    }
  });
});

afterAll(async () => {
  await teardown();
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe('employees', () => {
  test('everyone signed in reads the roster; only parent-org staff read the audit trail', async () => {
    await assertSucceeds(getDoc(doc(as(PARENT_ADMIN_UID), 'employees', 'emp-hr-1')));
    await assertSucceeds(getDoc(doc(as(SUBSIDIARY_USER_UID), 'employees', 'emp-hr-1')));
    await assertSucceeds(getDoc(doc(as(PARENT_ADMIN_UID), 'employees', 'emp-hr-1', 'audit', 'a1')));
    await assertFails(getDoc(doc(as(SUBSIDIARY_USER_UID), 'employees', 'emp-hr-1', 'audit', 'a1')));
  });

  test('parent-org staff create and edit a record', async () => {
    const db = as(PARENT_ADMIN_UID);
    await assertSucceeds(setDoc(doc(db, 'employees', 'emp-hr-2'), { firstName: 'Ben', lastName: 'Mukasa', employmentStatus: 'probation' }));
    await assertSucceeds(updateDoc(doc(db, 'employees', 'emp-hr-1'), { preferredName: 'Addie' }));
    await assertSucceeds(setDoc(doc(db, 'employees', 'emp-hr-1', 'audit', 'a2'), { action: 'updated' }));
  });

  test('a brand member writes none of it', async () => {
    const db = as(SUBSIDIARY_USER_UID);
    await assertFails(setDoc(doc(db, 'employees', 'emp-hr-3'), { firstName: 'X', lastName: 'Y' }));
    await assertFails(updateDoc(doc(db, 'employees', 'emp-hr-1'), { preferredName: 'Z' }));
    await assertFails(setDoc(doc(db, 'employees', 'emp-hr-1', 'audit', 'a3'), { action: 'updated' }));
    await assertFails(deleteDoc(doc(db, 'employees', 'emp-hr-1')));
  });

  test('nobody changes standing from a client, not even an admin', async () => {
    const db = as(PARENT_ADMIN_UID);
    const ref = doc(db, 'employees', 'emp-hr-1');
    await assertFails(updateDoc(ref, { employmentStatus: 'terminated' }));
    await assertFails(updateDoc(ref, { employmentPeriods: [] }));
    await assertFails(updateDoc(ref, { terminationReason: 'resignation' }));
    await assertFails(updateDoc(ref, { terminationNotes: 'x' }));
    await assertFails(updateDoc(ref, { preferredName: 'Ada', employmentStatus: 'resigned' }));
  });

  test('the audit trail is append-only', async () => {
    const db = as(PARENT_ADMIN_UID);
    await assertFails(updateDoc(doc(db, 'employees', 'emp-hr-1', 'audit', 'a1'), { action: 'rewritten' }));
    await assertFails(deleteDoc(doc(db, 'employees', 'emp-hr-1', 'audit', 'a1')));
  });
});

describe('pay', () => {
  test('pay is read only by whoever runs payroll', async () => {
    await assertSucceeds(getDoc(doc(as(PARENT_ADMIN_UID), 'employee_pay', 'emp-hr-1')));
    await assertFails(getDoc(doc(as(SUBSIDIARY_USER_UID), 'employee_pay', 'emp-hr-1')));
  });

  test('parent-org staff set pay on its own record, with pay keys only; a brand member cannot', async () => {
    const ok = { employeeId: 'emp-hr-2', basicSalary: 1500000, grossSalary: 1500000, currency: 'UGX' };
    await assertSucceeds(setDoc(doc(as(PARENT_ADMIN_UID), 'employee_pay', 'emp-hr-2'), ok));
    await assertFails(setDoc(doc(as(PARENT_ADMIN_UID), 'employee_pay', 'emp-hr-4'), { ...ok, employeeId: 'emp-hr-4', bankAccountNumber: '1' }));
    await assertFails(setDoc(doc(as(PARENT_ADMIN_UID), 'employee_pay', 'emp-hr-5'), { ...ok }));
    await assertFails(setDoc(doc(as(SUBSIDIARY_USER_UID), 'employee_pay', 'emp-hr-2'), ok));
    await assertFails(deleteDoc(doc(as(PARENT_ADMIN_UID), 'employee_pay', 'emp-hr-1')));
  });

  test('no write puts pay back on the readable employee record', async () => {
    const db = as(PARENT_ADMIN_UID);
    await assertFails(setDoc(doc(db, 'employees', 'emp-hr-6'), { firstName: 'P', customFields: { basicSalary: 1 } }));
    await assertFails(updateDoc(doc(db, 'employees', 'emp-hr-1'), { customFields: { grossSalary: 1 } }));
    // A legacy record can be edited around its pay, or have all of it removed, never changed.
    await assertSucceeds(updateDoc(doc(db, 'employees', 'emp-legacy'), { preferredName: 'O' }));
    await assertFails(updateDoc(doc(db, 'employees', 'emp-legacy'), { customFields: { basicSalary: 5, nssfNumber: 'N1' } }));
    await assertSucceeds(updateDoc(doc(db, 'employees', 'emp-legacy'), { customFields: { nssfNumber: 'N1' } }));
  });
});

describe('leave', () => {
  test('parent-org staff read and write requests, balances, approvals, delegation and the calendar', async () => {
    const db = as(PARENT_ADMIN_UID);
    for (const name of LEAVE_HR_ONLY) {
      await assertSucceeds(getDoc(doc(db, name, 'seed')));
      await assertSucceeds(setDoc(doc(db, name, 'new'), { employeeId: 'emp-hr-1' }));
    }
  });

  test('a brand member reads and writes none of them', async () => {
    const db = as(SUBSIDIARY_USER_UID);
    for (const name of LEAVE_HR_ONLY) {
      await assertFails(getDoc(doc(db, name, 'seed')));
      await assertFails(setDoc(doc(db, name, 'theirs'), { employeeId: 'emp-hr-1' }));
      await assertFails(updateDoc(doc(db, name, 'seed'), { status: 'approved' }));
    }
  });

  test('policies and public holidays are read by anyone signed in, written by parent-org staff', async () => {
    for (const name of LEAVE_OPEN_READ) {
      await assertSucceeds(getDoc(doc(as(SUBSIDIARY_USER_UID), name, 'seed')));
      await assertFails(setDoc(doc(as(SUBSIDIARY_USER_UID), name, 'theirs'), { name: 'x' }));
      await assertSucceeds(setDoc(doc(as(PARENT_ADMIN_UID), name, 'new'), { name: 'x' }));
    }
  });

  test('balance history is never rewritten', async () => {
    const db = as(PARENT_ADMIN_UID);
    await assertFails(updateDoc(doc(db, 'leave_balance_history', 'seed'), { days: 99 }));
    await assertFails(deleteDoc(doc(db, 'leave_balance_history', 'seed')));
  });
});

describe('payroll', () => {
  test('parent-org staff read and write every payroll collection', async () => {
    const db = as(PARENT_ADMIN_UID);
    for (const name of PAYROLL) {
      await assertSucceeds(getDoc(doc(db, name, 'seed')));
      await assertSucceeds(setDoc(doc(db, name, 'new'), { employeeId: 'emp-hr-1' }));
    }
  });

  test('a brand member reads no payslip, advance, deduction or tax table, and writes none', async () => {
    const db = as(SUBSIDIARY_USER_UID);
    for (const name of PAYROLL) {
      await assertFails(getDoc(doc(db, name, 'seed')));
      await assertFails(setDoc(doc(db, name, 'theirs'), { employeeId: 'emp-hr-1' }));
      await assertFails(updateDoc(doc(db, name, 'seed'), { status: 'approved' }));
    }
  });

  test('a batch, a run, a payslip and a salary revision are never deleted from a client', async () => {
    const db = as(PARENT_ADMIN_UID);
    for (const name of ['payrollBatches', 'monthlyPayrollRuns', 'payroll', 'salaryRevisions']) {
      await assertFails(deleteDoc(doc(db, name, 'seed')));
    }
  });
});

describe('payment methods and remittances', () => {
  test('parent-org staff read them; nobody writes them from a client', async () => {
    const db = as(PARENT_ADMIN_UID);
    for (const name of CALLABLE_ONLY) {
      await assertSucceeds(getDoc(doc(db, name, 'seed')));
      await assertFails(setDoc(doc(db, name, 'new'), { employeeId: 'emp-hr-1', status: 'verified' }));
      await assertFails(updateDoc(doc(db, name, 'seed'), { status: 'verified', isDefault: true }));
      await assertFails(deleteDoc(doc(db, name, 'seed')));
    }
  });

  test('a brand member reads neither', async () => {
    const db = as(SUBSIDIARY_USER_UID);
    for (const name of CALLABLE_ONLY) {
      await assertFails(getDoc(doc(db, name, 'seed')));
    }
  });
});
