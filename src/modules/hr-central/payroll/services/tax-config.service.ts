/**
 * Payroll Tax Schedule configuration.
 *
 * The statutory PAYE / LST band tables live as constants in
 * `uganda-tax-constants.ts`. Finance can override them at runtime via the
 * Tax Schedules editor; the override is stored in a single Firestore doc
 * (`payrollTaxConfig/{countryCode}`) and read by the payroll calculator so edits take
 * effect on the next calculated batch.
 *
 * Firestore can't store `Infinity`, so the open-ended top band carries
 * `maxAmount: null` / `maxAnnualIncome: null` at rest and is hydrated to
 * `Infinity` for the calculators (`toRuntimeBands`).
 *
 * Everything degrades safely: a missing or invalid doc falls back to the
 * statutory constants, and `validateTaxConfig` guards writes.
 */
import { doc, getDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/core/services/firebase';
import { setDoc } from '@/shared/services/firebase/firestore-writes';
import { withTimeout } from '@/shared/utils/withTimeout';
import { UGANDA_PAYE_BANDS, LST_BANDS, PAYROLL_CONFIG } from '../constants/uganda-tax-constants';
import type { PayeBandLike, LstBandLike } from '../utils/tax-calculator';

const TAX_CONFIG_COLLECTION = 'payrollTaxConfig';
/**
 * Tax tables are stored one document per country code. Uganda is the only
 * country with a statutory default compiled in; another country is added as
 * data (its own document) plus an entry here once payroll is run there.
 */
export const DEFAULT_PAYROLL_COUNTRY = 'UG';
export const PAYROLL_COUNTRIES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'UG', label: 'Uganda' },
];
const CACHE_TTL_MS = 60_000;

// `null` max = open-ended (Infinity at runtime).
export interface PayeBandConfig {
  id: string;
  label: string;
  minAmount: number;
  maxAmount: number | null;
  rate: number; // 0..1
}

export interface LstBandConfig {
  id: string;
  label: string;
  minAnnualIncome: number;
  maxAnnualIncome: number | null;
  annualTax: number;
}

export interface PayrollTaxConfig {
  payeBands: PayeBandConfig[];
  lstBands: LstBandConfig[];
  lstInstallmentsPerYear: number;
  source: 'statutory-default' | 'custom';
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: Timestamp | null;
  notes?: string;
}

const INFINITY_TO_NULL = (n: number): number | null => (n === Infinity ? null : n);
const NULL_TO_INFINITY = (n: number | null | undefined): number =>
  (n === null || n === undefined ? Infinity : n);

/** Statutory schedule as an editable config object (the reset-to-default baseline). */
export function getDefaultTaxConfig(): PayrollTaxConfig {
  return {
    payeBands: UGANDA_PAYE_BANDS.map(b => ({
      id: b.id,
      label: b.label,
      minAmount: b.minAmount,
      maxAmount: INFINITY_TO_NULL(b.maxAmount),
      rate: b.rate,
    })),
    lstBands: LST_BANDS.map(b => ({
      id: b.id,
      label: b.label,
      minAnnualIncome: b.minAnnualIncome,
      maxAnnualIncome: INFINITY_TO_NULL(b.maxAnnualIncome),
      annualTax: b.annualTax,
    })),
    lstInstallmentsPerYear: PAYROLL_CONFIG.lstInstallmentsPerYear || 12,
    source: 'statutory-default',
  };
}

/** Runtime band tables (Infinity hydrated) for the pure calculators. */
export function toRuntimeBands(config: PayrollTaxConfig): {
  payeBands: PayeBandLike[];
  lstBands: LstBandLike[];
  lstInstallmentsPerYear: number;
} {
  return {
    payeBands: config.payeBands.map(b => ({
      id: b.id,
      label: b.label,
      minAmount: b.minAmount,
      maxAmount: NULL_TO_INFINITY(b.maxAmount),
      rate: b.rate,
    })),
    lstBands: config.lstBands.map(b => ({
      id: b.id,
      label: b.label,
      minAnnualIncome: b.minAnnualIncome,
      maxAnnualIncome: NULL_TO_INFINITY(b.maxAnnualIncome),
      annualTax: b.annualTax,
    })),
    lstInstallmentsPerYear: config.lstInstallmentsPerYear,
  };
}

export interface TaxConfigValidation { valid: boolean; errors: string[] }

function validateBands(
  bands: Array<{ min: number; max: number | null; value: number; label: string }>,
  kind: string,
  opts: { rate?: boolean },
): string[] {
  const errors: string[] = [];
  if (!Array.isArray(bands) || bands.length === 0) {
    errors.push(`${kind}: at least one band is required.`);
    return errors;
  }
  bands.forEach((b, i) => {
    if (!Number.isFinite(b.min) || b.min < 0) errors.push(`${kind} band ${i + 1}: lower bound must be ≥ 0.`);
    if (b.max !== null && (!Number.isFinite(b.max) || b.max <= b.min)) {
      errors.push(`${kind} band ${i + 1}: upper bound must be greater than the lower bound (or blank for the top band).`);
    }
    if (i < bands.length - 1 && b.max === null) errors.push(`${kind} band ${i + 1}: only the last band may be open-ended.`);
    if (i === bands.length - 1 && b.max !== null) errors.push(`${kind}: the last band must be open-ended (blank upper bound).`);
    if (opts.rate) {
      if (!Number.isFinite(b.value) || b.value < 0 || b.value > 1) errors.push(`${kind} band ${i + 1}: rate must be between 0 and 1.`);
    } else if (!Number.isFinite(b.value) || b.value < 0) {
      errors.push(`${kind} band ${i + 1}: amount must be ≥ 0.`);
    }
    if (i > 0) {
      const prev = bands[i - 1];
      if (prev.max !== null && b.min !== prev.max + 1) {
        errors.push(`${kind} band ${i + 1}: lower bound should be ${prev.max + 1} to sit flush against the previous band.`);
      }
    }
  });
  return errors;
}

export function validateTaxConfig(config: PayrollTaxConfig): TaxConfigValidation {
  const errors: string[] = [
    ...validateBands(
      config.payeBands.map(b => ({ min: b.minAmount, max: b.maxAmount, value: b.rate, label: b.label })),
      'PAYE', { rate: true },
    ),
    ...validateBands(
      config.lstBands.map(b => ({ min: b.minAnnualIncome, max: b.maxAnnualIncome, value: b.annualTax, label: b.label })),
      'LST', {},
    ),
  ];
  if (!Number.isInteger(config.lstInstallmentsPerYear) || config.lstInstallmentsPerYear < 1 || config.lstInstallmentsPerYear > 12) {
    errors.push('LST installments per year must be a whole number between 1 and 12.');
  }
  return { valid: errors.length === 0, errors };
}

const cache = new Map<string, { value: PayrollTaxConfig; at: number }>();

/** Invalidate the in-memory cache (called after a save). */
export function invalidateTaxConfigCache(): void {
  cache.clear();
}

/**
 * Active tax schedule — the Finance override if a valid one is stored,
 * otherwise the statutory default. Cached for 60s so a batch run doesn't
 * re-read per employee.
 */
export async function getActiveTaxConfig(
  force = false,
  countryCode: string = DEFAULT_PAYROLL_COUNTRY,
): Promise<PayrollTaxConfig> {
  const hit = cache.get(countryCode);
  if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  // Only Uganda has a statutory default. Another country's pay is never
  // taxed on Uganda's tables: without its own stored tables, refuse.
  const hasDefault = countryCode === DEFAULT_PAYROLL_COUNTRY;
  let value: PayrollTaxConfig | null = hasDefault ? getDefaultTaxConfig() : null;
  try {
    const snap = await withTimeout(getDoc(doc(db, TAX_CONFIG_COLLECTION, countryCode)), 'Load');
    if (snap.exists()) {
      const data = snap.data() as PayrollTaxConfig;
      const candidate: PayrollTaxConfig = {
        payeBands: data.payeBands || [],
        lstBands: data.lstBands || [],
        lstInstallmentsPerYear: data.lstInstallmentsPerYear ?? (PAYROLL_CONFIG.lstInstallmentsPerYear || 12),
        source: 'custom',
        updatedBy: data.updatedBy,
        updatedByName: data.updatedByName,
        updatedAt: data.updatedAt ?? null,
        notes: data.notes,
      };
      // Only trust a stored config that passes validation — never let a bad
      // doc break payroll; fall back to statutory instead.
      if (validateTaxConfig(candidate).valid) value = candidate;
      else console.error('[payroll] stored payrollTaxConfig is invalid — using statutory defaults', validateTaxConfig(candidate).errors);
    }
  } catch (err) {
    console.error('[payroll] failed to load payrollTaxConfig — using statutory defaults', err);
  }
  if (!value) throw new Error(`No tax tables are set up for ${countryCode}. Add them before running payroll there.`);
  cache.set(countryCode, { value, at: Date.now() });
  return value;
}

export async function saveTaxConfig(
  config: PayrollTaxConfig,
  userId: string,
  userName = '',
  countryCode: string = DEFAULT_PAYROLL_COUNTRY,
): Promise<void> {
  const { valid, errors } = validateTaxConfig(config);
  if (!valid) throw new Error(`Invalid tax schedule:\n${errors.join('\n')}`);

  const payload = {
    payeBands: config.payeBands.map(b => ({
      id: b.id, label: b.label, minAmount: b.minAmount, maxAmount: b.maxAmount ?? null, rate: b.rate,
    })),
    lstBands: config.lstBands.map(b => ({
      id: b.id, label: b.label, minAnnualIncome: b.minAnnualIncome, maxAnnualIncome: b.maxAnnualIncome ?? null, annualTax: b.annualTax,
    })),
    lstInstallmentsPerYear: config.lstInstallmentsPerYear,
    source: 'custom' as const,
    updatedBy: userId,
    updatedByName: userName,
    updatedAt: Timestamp.now(),
    ...(config.notes ? { notes: config.notes } : {}),
  };
  await withTimeout(setDoc(doc(db, TAX_CONFIG_COLLECTION, countryCode), payload), 'Save');
  invalidateTaxConfigCache();
}
