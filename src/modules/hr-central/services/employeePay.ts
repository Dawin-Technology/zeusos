/**
 * Where a person's pay lives: `employee_pay/{employeeId}`, read only by the
 * people who run payroll. The employee record is readable by everyone signed
 * in, so pay must not sit on it (`customFields` held it before).
 *
 * Until the one-off copy (`scripts/backfill-employee-pay.cjs`) has run, a
 * reader that finds no pay record falls back to the legacy `customFields`.
 * Pure: no Firestore. Firestore reads and writes are in employeePay.service.ts.
 *
 * Lockstep with functions/src/hr-central/lib/employeePay.js.
 */

import { FUNCTIONAL_CURRENCY } from '@/shared/constants/functionalCurrency';

export const EMPLOYEE_PAY_COLLECTION = 'employee_pay';
export const ALLOWANCE_FIELDS = ['housingAllowance', 'transportAllowance', 'lunchAllowance', 'otherAllowances'] as const;
export const PAY_FIELDS = ['basicSalary', 'housingAllowance', 'transportAllowance', 'lunchAllowance', 'otherAllowances', 'grossSalary', 'currency'] as const;

export interface EmployeePay {
  basicSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  lunchAllowance: number;
  otherAllowances: number;
  /** Always basic plus every allowance. */
  grossSalary: number;
  currency: string;
}

export type PayAmounts = Partial<Record<(typeof PAY_FIELDS)[number], unknown>>;

function amount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A normalised pay record from any stored shape. */
export function normalisePay(source: PayAmounts | null | undefined): EmployeePay {
  const s = source ?? {};
  const pay: EmployeePay = {
    basicSalary: amount(s.basicSalary),
    housingAllowance: amount(s.housingAllowance),
    transportAllowance: amount(s.transportAllowance),
    lunchAllowance: amount(s.lunchAllowance),
    otherAllowances: amount(s.otherAllowances),
    grossSalary: 0,
    currency: String(s.currency || FUNCTIONAL_CURRENCY).toUpperCase(),
  };
  pay.grossSalary = pay.basicSalary + ALLOWANCE_FIELDS.reduce((sum, key) => sum + pay[key], 0);
  return pay;
}

/** The pay to use: the pay record when there is one, else the legacy fields on the employee. */
export function payOf(
  payRecord: PayAmounts | null | undefined,
  employee?: { customFields?: Record<string, unknown> } | null,
): EmployeePay {
  if (payRecord) return normalisePay(payRecord);
  return normalisePay((employee?.customFields ?? {}) as PayAmounts);
}

/** `customFields` with every pay key removed, for a write to the employee record. */
export function withoutPay(customFields: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(customFields ?? {}) };
  for (const key of PAY_FIELDS) delete out[key];
  return out;
}
