/**
 * Arrears computation tests.
 *
 * The headline scenario is the real one: three promotions awarded in June
 * 2026, effective 1 January 2026, with January–May already paid at the old
 * rate. Expected total 3,969,430.
 */
import { describe, it, expect } from 'vitest';
import { computeArrears, arrearsEarningsDescriptions } from '../arrears';
import type { EmployeePayroll } from '../../types/payroll.types';

function slip(o: {
  year?: number;
  month: number;
  basic: number;
  factor?: number;
}): EmployeePayroll {
  const factor = o.factor ?? 1;
  return {
    year: o.year ?? 2026,
    month: o.month,
    basicSalary: Math.round(o.basic * factor),
    proration: {
      prorationFactor: factor,
      isProrated: factor !== 1,
      reason: 'none',
      totalDays: 30,
      workedDays: 30,
      unpaidDays: 0,
    },
    earnings: [],
    deductions: [],
    grossPay: Math.round(o.basic * factor),
    totalStatutoryDeductions: 0,
    netPay: Math.round(o.basic * factor),
  } as unknown as EmployeePayroll;
}

const JAN_1_2026 = new Date(2026, 0, 1);

describe('computeArrears', () => {
  it('computes the real three-promotion case', () => {
    // Ronald Aweko 325,195 -> 517,494, effective 2026-01-01, Jan-May paid old.
    const payrolls = [1, 2, 3, 4, 5].map((month) => slip({ month, basic: 325_195 }));

    const result = computeArrears({
      newBasicSalary: 517_494,
      effectiveDate: JAN_1_2026,
      payrolls,
      upTo: { year: 2026, month: 5 },
    });

    expect(result.monthsCovered).toBe(5);
    expect(result.totalAmount).toBe(961_495); // 192,299 x 5
    expect(result.gaps).toEqual([]);
  });

  it('the three promotions together total 3,969,430', () => {
    const cases = [
      { old: 325_195, next: 517_494 },
      { old: 619_141, next: 926_782 },
      { old: 325_195, next: 619_141 },
    ];

    const total = cases.reduce((sum, c) => {
      const payrolls = [1, 2, 3, 4, 5].map((month) => slip({ month, basic: c.old }));
      return (
        sum +
        computeArrears({
          newBasicSalary: c.next,
          effectiveDate: JAN_1_2026,
          payrolls,
          upTo: { year: 2026, month: 5 },
        }).totalAmount
      );
    }, 0);

    expect(total).toBe(3_969_430);
  });

  it('excludes periods after the cut-off — those get the new rate directly', () => {
    // June already carries the new rate; claiming arrears for it would pay twice.
    const payrolls = [
      ...[1, 2, 3, 4, 5].map((month) => slip({ month, basic: 325_195 })),
      slip({ month: 6, basic: 517_494 }),
    ];

    const result = computeArrears({
      newBasicSalary: 517_494,
      effectiveDate: JAN_1_2026,
      payrolls,
      upTo: { year: 2026, month: 5 },
    });

    expect(result.monthsCovered).toBe(5);
    expect(result.periods.map((p) => p.period)).not.toContain('2026-06');
  });

  it('skips a period already paid at or above the new rate', () => {
    // Makes the computation safe to re-run after partial correction.
    const payrolls = [
      slip({ month: 1, basic: 325_195 }),
      slip({ month: 2, basic: 517_494 }), // already corrected
      slip({ month: 3, basic: 325_195 }),
    ];

    const result = computeArrears({
      newBasicSalary: 517_494,
      effectiveDate: JAN_1_2026,
      payrolls,
      upTo: { year: 2026, month: 3 },
    });

    expect(result.periods.map((p) => p.period)).toEqual(['2026-01', '2026-03']);
    expect(result.totalAmount).toBe(192_299 * 2);
  });

  it('REPORTS skipped periods rather than dropping them silently', () => {
    // The dangerous case: a payslip RESTATED to the new rate after being
    // PAID at the old one is indistinguishable from one paid correctly.
    // Against live data this was 793,886 computed vs 3,969,430 owed.
    const payrolls = [
      slip({ month: 1, basic: 325_195 }),
      ...[2, 3, 4, 5].map((month) => slip({ month, basic: 517_494 })), // restated
    ];

    const result = computeArrears({
      newBasicSalary: 517_494,
      effectiveDate: JAN_1_2026,
      payrolls,
      upTo: { year: 2026, month: 5 },
    });

    expect(result.totalAmount).toBe(192_299); // the under-computed figure
    expect(result.skipped.map((s) => s.period)).toEqual([
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
    ]);
    expect(result.skipped[0]).toMatchObject({
      paidRate: 517_494,
      reason: 'at_or_above_new_rate',
    });
  });

  it('reports periods with no payslip as gaps rather than estimating them', () => {
    // Promotions here have effective dates predating every stored payslip.
    // Guessing what a manual payroll paid is how you underpay quietly.
    const payrolls = [slip({ year: 2026, month: 1, basic: 325_195 })];

    const result = computeArrears({
      newBasicSalary: 517_494,
      effectiveDate: new Date(2025, 9, 1), // 2025-10-01
      payrolls,
      upTo: { year: 2026, month: 1 },
    });

    expect(result.gaps.map((g) => g.period)).toEqual([
      '2025-10',
      '2025-11',
      '2025-12',
    ]);
    expect(result.monthsCovered).toBe(1);
    // Gaps are NOT estimated into the total.
    expect(result.totalAmount).toBe(192_299);
  });

  it('prorates a part-month payslip', () => {
    // A half-month joiner is owed half a month of arrears.
    const payrolls = [slip({ month: 1, basic: 1_000_000, factor: 0.5 })];

    const result = computeArrears({
      newBasicSalary: 1_200_000,
      effectiveDate: JAN_1_2026,
      payrolls,
      upTo: { year: 2026, month: 1 },
    });

    expect(result.periods[0].factor).toBe(0.5);
    expect(result.totalAmount).toBe(100_000); // 200,000 x 0.5
  });

  it('prorates the effective month when the date is mid-month', () => {
    // Effective 16 Jan of a 31-day month -> 16 of 31 days.
    const payrolls = [slip({ month: 1, basic: 1_000_000 })];

    const result = computeArrears({
      newBasicSalary: 1_310_000,
      effectiveDate: new Date(2026, 0, 16),
      payrolls,
      upTo: { year: 2026, month: 1 },
    });

    expect(result.periods[0].factor).toBeCloseTo(16 / 31, 5);
    expect(result.totalAmount).toBe(Math.round(310_000 * (16 / 31)));
  });

  it('applies the effective-month proration only to that month', () => {
    const payrolls = [1, 2].map((month) => slip({ month, basic: 1_000_000 }));

    const result = computeArrears({
      newBasicSalary: 1_100_000,
      effectiveDate: new Date(2026, 0, 16),
      payrolls,
      upTo: { year: 2026, month: 2 },
    });

    expect(result.periods[0].factor).toBeCloseTo(16 / 31, 5);
    expect(result.periods[1].factor).toBe(1);
  });

  it('spans a year boundary', () => {
    const payrolls = [
      slip({ year: 2025, month: 11, basic: 500_000 }),
      slip({ year: 2025, month: 12, basic: 500_000 }),
      slip({ year: 2026, month: 1, basic: 500_000 }),
    ];

    const result = computeArrears({
      newBasicSalary: 600_000,
      effectiveDate: new Date(2025, 10, 1),
      payrolls,
      upTo: { year: 2026, month: 1 },
    });

    expect(result.periods.map((p) => p.period)).toEqual(['2025-11', '2025-12', '2026-01']);
    expect(result.totalAmount).toBe(300_000);
  });

  it('returns nothing when the effective date is after the cut-off', () => {
    const result = computeArrears({
      newBasicSalary: 600_000,
      effectiveDate: new Date(2026, 6, 1),
      payrolls: [slip({ month: 1, basic: 500_000 })],
      upTo: { year: 2026, month: 5 },
    });

    expect(result).toEqual({
      periods: [],
      gaps: [],
      skipped: [],
      totalAmount: 0,
      monthsCovered: 0,
    });
  });

  it('returns nothing for a pay cut', () => {
    // A downward revision creates no arrears. Recovering an overpayment is a
    // separate decision, not something to net off silently here.
    const result = computeArrears({
      newBasicSalary: 400_000,
      effectiveDate: JAN_1_2026,
      payrolls: [slip({ month: 1, basic: 500_000 })],
      upTo: { year: 2026, month: 1 },
    });

    expect(result.totalAmount).toBe(0);
    expect(result.periods).toEqual([]);
  });

  it('ignores payslip order', () => {
    const payrolls = [3, 1, 2].map((month) => slip({ month, basic: 325_195 }));

    const result = computeArrears({
      newBasicSalary: 517_494,
      effectiveDate: JAN_1_2026,
      payrolls,
      upTo: { year: 2026, month: 3 },
    });

    expect(result.periods.map((p) => p.period)).toEqual(['2026-01', '2026-02', '2026-03']);
  });
});

describe('arrearsEarningsDescriptions', () => {
  it('produces one labelled line per period, not a lump', () => {
    const computation = computeArrears({
      newBasicSalary: 517_494,
      effectiveDate: JAN_1_2026,
      payrolls: [1, 2].map((month) => slip({ month, basic: 325_195 })),
      upTo: { year: 2026, month: 2 },
    });

    const lines = arrearsEarningsDescriptions(computation);

    expect(lines).toEqual([
      { description: 'Salary arrears — 2026-01', amount: 192_299, period: '2026-01' },
      { description: 'Salary arrears — 2026-02', amount: 192_299, period: '2026-02' },
    ]);
  });
});
