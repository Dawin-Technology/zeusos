/**
 * Tax tables are one document per country. Uganda has a compiled-in
 * statutory default; any other country must have its own stored tables and
 * is never taxed on Uganda's.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getDoc = vi.fn();
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, col: string, id: string) => ({ path: `${col}/${id}` }),
  getDoc: (ref: { path: string }) => getDoc(ref),
  Timestamp: { now: () => ({ seconds: 0, nanoseconds: 0 }) },
}));
vi.mock('../../../../../shared/services/firebase/firestore', () => ({ db: {} }));
vi.mock('@/shared/services/firebase/firestore-writes', () => ({ setDoc: vi.fn() }));

import {
  DEFAULT_PAYROLL_COUNTRY,
  PAYROLL_COUNTRIES,
  getActiveTaxConfig,
  getDefaultTaxConfig,
  invalidateTaxConfigCache,
} from '../tax-config.service';

beforeEach(() => {
  getDoc.mockReset();
  invalidateTaxConfigCache();
});

describe('tax tables by country', () => {
  it('lists Uganda as the default country', () => {
    expect(DEFAULT_PAYROLL_COUNTRY).toBe('UG');
    expect(PAYROLL_COUNTRIES.map((c) => c.code)).toContain('UG');
  });

  it('reads the document named after the country', async () => {
    getDoc.mockResolvedValue({ exists: () => false });
    await getActiveTaxConfig(true);
    expect(getDoc.mock.calls[0][0].path).toBe('payrollTaxConfig/UG');
    await expect(getActiveTaxConfig(true, 'KE')).rejects.toThrow(/KE/);
    expect(getDoc.mock.calls[1][0].path).toBe('payrollTaxConfig/KE');
  });

  it('falls back to the statutory default for Uganda only', async () => {
    getDoc.mockResolvedValue({ exists: () => false });
    expect((await getActiveTaxConfig(true)).source).toBe('statutory-default');
    await expect(getActiveTaxConfig(true, 'KE')).rejects.toThrow(/No tax tables/);
  });

  it('uses another country’s own stored tables', async () => {
    const stored = { ...getDefaultTaxConfig(), source: 'custom' };
    getDoc.mockResolvedValue({ exists: () => true, data: () => stored });
    const ke = await getActiveTaxConfig(true, 'KE');
    expect(ke.source).toBe('custom');
  });
});
