import { describe, it, expect } from 'vitest';
import { calculateLST, roundCurrency } from '../tax-calculator';
import { LST_BANDS } from '../../constants/uganda-tax-constants';

/**
 * Regression tests for the LST calibration Finance flagged:
 *  - band is picked from the employee's ANNUAL income (monthlyGross × 12)
 *  - the amount is a FLAT annualLST / 12 every payslip (no front-loading
 *    by dividing the remaining band over the remaining fiscal months)
 */
describe('calculateLST', () => {
  const bandFor = (annualIncome: number) =>
    LST_BANDS.find(
      b => annualIncome >= b.minAnnualIncome &&
        (b.maxAnnualIncome === Infinity || annualIncome <= b.maxAnnualIncome),
    )!;

  it('exempts low earners', () => {
    const r = calculateLST(150_000); // 1.8M/yr → below the exempt ceiling
    expect(r.annualLST).toBe(0);
    expect(r.monthlyLST).toBe(0);
  });

  it('bands off annualised gross and charges annualLST / 12 flat', () => {
    const monthly = 500_000; // 6.0M/yr
    const band = bandFor(monthly * 12);
    const r = calculateLST(monthly);
    expect(r.applicableBand).toBe(band.id);
    expect(r.annualLST).toBe(band.annualTax);
    expect(r.monthlyLST).toBe(roundCurrency(band.annualTax / 12));
  });

  it('twelve flat installments reconstruct the annual band', () => {
    const monthly = 850_000; // ~10.2M/yr → a non-zero band
    const r = calculateLST(monthly);
    expect(r.monthlyLST * 12).toBeGreaterThanOrEqual(r.annualLST - 12); // rounding tolerance
    expect(r.monthlyLST * 12).toBeLessThanOrEqual(r.annualLST + 12);
  });

  it('honours a custom installmentsPerYear spread', () => {
    const monthly = 500_000;
    const base = calculateLST(monthly);
    const overFour = calculateLST(monthly, { installmentsPerYear: 4 });
    expect(overFour.annualLST).toBe(base.annualLST);
    expect(overFour.monthlyLST).toBe(roundCurrency(base.annualLST / 4));
  });

  it('honours custom override bands', () => {
    const bands = [
      { id: 'b0', label: 'Exempt', minAnnualIncome: 0, maxAnnualIncome: 3_000_000, annualTax: 0 },
      { id: 'b1', label: 'Flat', minAnnualIncome: 3_000_001, maxAnnualIncome: Infinity, annualTax: 120_000 },
    ];
    const r = calculateLST(500_000, { bands }); // 6.0M/yr → b1
    expect(r.applicableBand).toBe('b1');
    expect(r.annualLST).toBe(120_000);
    expect(r.monthlyLST).toBe(roundCurrency(120_000 / 12));
  });

  it('falls back to statutory bands when given an empty override', () => {
    const monthly = 500_000;
    const r = calculateLST(monthly, { bands: [] });
    expect(r.annualLST).toBe(bandFor(monthly * 12).annualTax);
  });
});
