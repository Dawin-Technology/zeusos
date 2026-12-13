/**
 * Pay movement decomposition tests.
 *
 * The scenarios are taken from live production payroll (Jan–Jun 2026), not
 * invented — each pins a case that actually misled a reader of this data.
 */
import { describe, it, expect } from 'vitest';
import {
  decomposePayroll,
  buildMovementSeries,
  findRateChanges,
} from '../payMovement';
import type { EmployeePayroll } from '../../types/payroll.types';

/** Minimal payslip factory — only the fields the decomposition reads. */
function slip(o: {
  year?: number;
  month: number;
  basic: number;
  factor?: number;
  overtime?: number;
  arrears?: number;
  bonus?: number;
  allowance?: number;
  statutory?: number;
  advance?: number;
  loan?: number;
  otherDed?: number;
  gross?: number;
  net?: number;
}): EmployeePayroll {
  const earnings = [
    { id: 'b', type: 'basic_salary', category: 'basic', description: 'Basic', amount: o.basic,
      taxable: true, taxableAmount: o.basic, nssfApplicable: true, nssfApplicableAmount: o.basic },
    ...(o.overtime ? [{ id: 'o', type: 'overtime', category: 'overtime', description: 'OT',
      amount: o.overtime, taxable: true, taxableAmount: o.overtime, nssfApplicable: true,
      nssfApplicableAmount: o.overtime }] : []),
    ...(o.arrears ? [{ id: 'a', type: 'arrears', category: 'basic', description: 'Arrears',
      amount: o.arrears, taxable: true, taxableAmount: o.arrears, nssfApplicable: true,
      nssfApplicableAmount: o.arrears }] : []),
    ...(o.bonus ? [{ id: 'bo', type: 'bonus', category: 'bonus', description: 'Bonus',
      amount: o.bonus, taxable: true, taxableAmount: o.bonus, nssfApplicable: true,
      nssfApplicableAmount: o.bonus }] : []),
    ...(o.allowance ? [{ id: 'al', type: 'allowance', category: 'allowance', description: 'Allow',
      amount: o.allowance, taxable: true, taxableAmount: o.allowance, nssfApplicable: true,
      nssfApplicableAmount: o.allowance }] : []),
  ];

  const deductions = [
    ...(o.statutory ? [{ id: 'p', type: 'paye', category: 'statutory', description: 'PAYE',
      amount: o.statutory, mandatory: true }] : []),
    ...(o.advance ? [{ id: 'ad', type: 'advance', category: 'voluntary', description: 'Advance',
      amount: o.advance, mandatory: false }] : []),
    ...(o.loan ? [{ id: 'ln', type: 'loan', category: 'voluntary', description: 'Loan',
      amount: o.loan, mandatory: false }] : []),
    ...(o.otherDed ? [{ id: 'od', type: 'other', category: 'voluntary', description: 'Other',
      amount: o.otherDed, mandatory: false }] : []),
  ];

  const gross = o.gross ?? o.basic + (o.overtime ?? 0) + (o.arrears ?? 0) + (o.bonus ?? 0) + (o.allowance ?? 0);

  return {
    year: o.year ?? 2026,
    month: o.month,
    basicSalary: o.basic,
    proration: { prorationFactor: o.factor ?? 1, isProrated: (o.factor ?? 1) !== 1,
      reason: 'none', totalDays: 30, workedDays: 30, unpaidDays: 0 },
    earnings,
    deductions,
    grossPay: gross,
    totalStatutoryDeductions: o.statutory ?? 0,
    netPay: o.net ?? gross - (o.statutory ?? 0) - (o.advance ?? 0) - (o.loan ?? 0) - (o.otherDed ?? 0),
  } as unknown as EmployeePayroll;
}

describe('decomposePayroll', () => {
  it('separates every component of a payslip', () => {
    const c = decomposePayroll(
      slip({ month: 3, basic: 1_000_000, overtime: 120_000, advance: 50_000,
        otherDed: 25_000, statutory: 300_000 })
    );

    expect(c.basicRate).toBe(1_000_000);
    expect(c.overtime).toBe(120_000);
    expect(c.recoveries).toBe(50_000);
    expect(c.otherDeductions).toBe(25_000);
    expect(c.statutory).toBe(300_000);
  });

  it('recovers the contracted rate from a prorated payslip', () => {
    // Joined mid-month: basic is half, but the salary was never cut.
    const c = decomposePayroll(slip({ month: 5, basic: 500_000, factor: 0.5 }));

    expect(c.basic).toBe(500_000);
    expect(c.basicRate).toBe(1_000_000);
  });

  it('groups advances and loans together as recoveries, apart from other deductions', () => {
    const c = decomposePayroll(
      slip({ month: 4, basic: 800_000, advance: 100_000, loan: 60_000, otherDed: 25_000 })
    );

    expect(c.recoveries).toBe(160_000);
    expect(c.otherDeductions).toBe(25_000);
  });

  it('survives a zero proration factor without dividing to Infinity', () => {
    // A full month of unpaid leave. Degenerate, but it must not produce NaN.
    const c = decomposePayroll(slip({ month: 6, basic: 0, factor: 0 }));

    expect(Number.isFinite(c.basicRate)).toBe(true);
    expect(c.basicRate).toBe(0);
  });
});

describe('buildMovementSeries', () => {
  it('orders by period regardless of input order', () => {
    // getPayrollHistory returns newest-first; comparing against the wrong
    // neighbour would invert every delta.
    const series = buildMovementSeries([
      slip({ month: 3, basic: 1_000_000 }),
      slip({ month: 1, basic: 1_000_000 }),
      slip({ month: 2, basic: 1_000_000 }),
    ]);

    expect(series.map((s) => s.period)).toEqual(['2026-01', '2026-02', '2026-03']);
  });

  it('gives the first period no delta and no drivers', () => {
    const series = buildMovementSeries([slip({ month: 1, basic: 1_000_000 })]);

    expect(series[0].delta).toBeNull();
    expect(series[0].drivers).toEqual([]);
    expect(series[0].basicRateChanged).toBe(false);
  });

  it('does NOT flag a rate change when only overtime moves', () => {
    // David Oryiworth's real shape: flat basic, net swinging on overtime
    // and deductions. The whole point — this must not look like a raise.
    const series = buildMovementSeries([
      slip({ month: 1, basic: 325_195, overtime: 87_500, otherDed: 197_000 }),
      slip({ month: 2, basic: 325_195, overtime: 24_375, otherDed: 193_000 }),
    ]);

    expect(series[1].basicRateChanged).toBe(false);
    expect(series[1].drivers[0].key).toBe('overtime');
  });

  it('flags a genuine rate change and ranks it first', () => {
    // Sharif Kimara's actual promotion: 325,195 → 619,141.
    const series = buildMovementSeries([
      slip({ month: 1, basic: 325_195, overtime: 20_625 }),
      slip({ month: 2, basic: 619_141, overtime: 62_500 }),
    ]);

    expect(series[1].basicRateChanged).toBe(true);
    expect(series[1].drivers[0].key).toBe('basic_rate');
    expect(series[1].drivers[0].amount).toBe(293_946);
  });

  it('does NOT flag a rate change when basic falls purely from proration', () => {
    // A leaver's final part-month. Basic halves; the rate is untouched.
    const series = buildMovementSeries([
      slip({ month: 1, basic: 1_000_000 }),
      slip({ month: 2, basic: 500_000, factor: 0.5 }),
    ]);

    expect(series[1].basicRateChanged).toBe(false);
    expect(series[1].drivers.find((d) => d.key === 'proration')?.amount).toBe(-500_000);
    expect(series[1].drivers.find((d) => d.key === 'basic_rate')).toBeUndefined();
  });

  it('separates a rate rise from a proration fall in the same period', () => {
    // Promoted AND left mid-month: rate 1.0M → 1.2M at half a month.
    const series = buildMovementSeries([
      slip({ month: 1, basic: 1_000_000 }),
      slip({ month: 2, basic: 600_000, factor: 0.5 }),
    ]);

    expect(series[1].basicRateChanged).toBe(true);
    expect(series[1].drivers.find((d) => d.key === 'basic_rate')?.amount).toBe(200_000);
    expect(series[1].drivers.find((d) => d.key === 'proration')?.amount).toBe(-600_000);
  });

  it('reports deductions as their signed effect on take-home pay', () => {
    // A bigger deduction reduces net, so it must read negative.
    const series = buildMovementSeries([
      slip({ month: 1, basic: 1_000_000, otherDed: 25_000 }),
      slip({ month: 2, basic: 1_000_000, otherDed: 100_000 }),
    ]);

    expect(series[1].drivers[0]).toMatchObject({ key: 'other_deductions', amount: -75_000 });
  });

  it('surfaces two drivers pulling the same way', () => {
    // Allan Ssempijja Apr→May: overtime up AND deductions down together.
    const series = buildMovementSeries([
      slip({ month: 4, basic: 1_081_282, overtime: 25_800, otherDed: 291_000 }),
      slip({ month: 5, basic: 1_081_282, overtime: 235_425, otherDed: 51_000 }),
    ]);

    expect(series[1].basicRateChanged).toBe(false);
    expect(series[1].drivers.map((d) => d.key)).toEqual(
      expect.arrayContaining(['overtime', 'other_deductions'])
    );
    expect(series[1].drivers.every((d) => d.amount > 0)).toBe(true);
  });

  it('attributes arrears separately from basic', () => {
    // Arrears must never be mistaken for a raise — the rate is unchanged.
    const series = buildMovementSeries([
      slip({ month: 5, basic: 325_195 }),
      slip({ month: 6, basic: 325_195, arrears: 800_000 }),
    ]);

    expect(series[1].basicRateChanged).toBe(false);
    expect(series[1].drivers[0]).toMatchObject({ key: 'arrears', amount: 800_000 });
  });

  it('omits components that did not move', () => {
    const series = buildMovementSeries([
      slip({ month: 1, basic: 1_000_000, overtime: 50_000 }),
      slip({ month: 2, basic: 1_000_000, overtime: 50_000 }),
    ]);

    expect(series[1].drivers).toEqual([]);
  });
});

describe('findRateChanges', () => {
  it('finds every rate change with its direction', () => {
    // Sunday Acaye's real series: one downward correction in February,
    // then flat. Exactly what an auditor needs surfaced.
    const series = buildMovementSeries([
      slip({ month: 1, basic: 1_235_083 }),
      slip({ month: 2, basic: 1_158_167 }),
      slip({ month: 3, basic: 1_158_167 }),
      slip({ month: 4, basic: 1_158_167 }),
    ]);

    const changes = findRateChanges(series);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toEqual({
      period: '2026-02',
      from: 1_235_083,
      to: 1_158_167,
      change: -76_916,
    });
  });

  it('returns nothing for a flat series however much else moves', () => {
    const series = buildMovementSeries([
      slip({ month: 1, basic: 325_195, overtime: 87_500, otherDed: 197_000 }),
      slip({ month: 2, basic: 325_195, overtime: 24_375, otherDed: 247_000 }),
      slip({ month: 3, basic: 325_195, overtime: 0, otherDed: 25_000 }),
    ]);

    expect(findRateChanges(series)).toEqual([]);
  });
});
