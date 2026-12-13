import { describe, it, expect } from 'vitest';
import {
  getDefaultTaxConfig,
  toRuntimeBands,
  validateTaxConfig,
  type PayrollTaxConfig,
} from '../tax-config.service';
import { calculatePAYE, calculateLST } from '../../utils/tax-calculator';

describe('tax-config', () => {
  it('default config round-trips the statutory bands and stays valid', () => {
    const cfg = getDefaultTaxConfig();
    expect(validateTaxConfig(cfg).valid).toBe(true);
    // open-ended top band stored as null, hydrated to Infinity at runtime
    expect(cfg.payeBands[cfg.payeBands.length - 1].maxAmount).toBeNull();
    const runtime = toRuntimeBands(cfg);
    expect(runtime.payeBands[runtime.payeBands.length - 1].maxAmount).toBe(Infinity);
    expect(runtime.lstBands[runtime.lstBands.length - 1].maxAnnualIncome).toBe(Infinity);
  });

  it('default runtime bands reproduce the statutory calculators', () => {
    const { payeBands, lstBands, lstInstallmentsPerYear } = toRuntimeBands(getDefaultTaxConfig());
    // 500k taxable: PAYE via default-vs-runtime bands must match
    expect(calculatePAYE(500_000, payeBands).netPAYE).toBe(calculatePAYE(500_000).netPAYE);
    expect(calculateLST(500_000, { bands: lstBands, installmentsPerYear: lstInstallmentsPerYear }).monthlyLST)
      .toBe(calculateLST(500_000).monthlyLST);
  });

  it('flags non-contiguous bands and bad rates', () => {
    const cfg: PayrollTaxConfig = {
      ...getDefaultTaxConfig(),
      payeBands: [
        { id: 'a', label: 'A', minAmount: 0, maxAmount: 100_000, rate: 0 },
        { id: 'b', label: 'B', minAmount: 200_000, maxAmount: null, rate: 1.5 }, // gap + rate>1
      ],
    };
    const res = validateTaxConfig(cfg);
    expect(res.valid).toBe(false);
    expect(res.errors.join(' ')).toMatch(/flush|rate/i);
  });

  it('requires the last band to be open-ended', () => {
    const cfg: PayrollTaxConfig = {
      ...getDefaultTaxConfig(),
      lstBands: [
        { id: 'x', label: 'X', minAnnualIncome: 0, maxAnnualIncome: 5_000_000, annualTax: 0 },
      ],
    };
    expect(validateTaxConfig(cfg).valid).toBe(false);
  });

  it('rejects out-of-range installments', () => {
    expect(validateTaxConfig({ ...getDefaultTaxConfig(), lstInstallmentsPerYear: 0 }).valid).toBe(false);
    expect(validateTaxConfig({ ...getDefaultTaxConfig(), lstInstallmentsPerYear: 13 }).valid).toBe(false);
  });
});
