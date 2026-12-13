import { describe, it, expect } from 'vitest';
import {
  addMonths,
  formatMonthLabel,
  buildAmortisationSchedule,
} from './advance-schedule';
import type { SalaryAdvance } from '../types/payroll-records.types';

function makeAdvance(overrides: Partial<SalaryAdvance> = {}): SalaryAdvance {
  return {
    id: 'adv1',
    employeeId: 'emp1',
    employeeName: 'Test Employee',
    requestDate: new Date('2026-01-01'),
    amount: 900_000,
    reason: 'test',
    repaymentMonths: 3,
    monthlyDeduction: 300_000,
    status: 'disbursed',
    totalRecovered: 0,
    balanceRemaining: 900_000,
    recoveryStartMonth: '2026-02',
    recoveryHistory: [],
    createdBy: 'u1',
    createdAt: new Date('2026-01-01'),
    ...overrides,
  };
}

describe('addMonths', () => {
  it('advances within a year', () => {
    expect(addMonths('2026-02', 1)).toBe('2026-03');
    expect(addMonths('2026-02', 3)).toBe('2026-05');
  });
  it('rolls over the year boundary', () => {
    expect(addMonths('2026-11', 2)).toBe('2027-01');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });
});

describe('formatMonthLabel', () => {
  it('formats a valid month', () => {
    expect(formatMonthLabel('2026-06')).toBe('Jun 2026');
  });
  it('passes malformed input through unchanged', () => {
    expect(formatMonthLabel('nope')).toBe('nope');
  });
});

describe('buildAmortisationSchedule', () => {
  it('builds an even 3-month plan that sums to the principal', () => {
    const s = buildAmortisationSchedule(makeAdvance(), '2026-01');
    expect(s.rows).toHaveLength(3);
    expect(s.rows.map(r => r.month)).toEqual(['2026-02', '2026-03', '2026-04']);
    expect(s.rows.map(r => r.plannedDeduction)).toEqual([300_000, 300_000, 300_000]);
    expect(s.totalPlanned).toBe(900_000);
    // Running balance walks principal -> 0.
    expect(s.rows.map(r => r.closingBalance)).toEqual([600_000, 300_000, 0]);
    expect(s.expectedCompletionMonth).toBe('2026-04');
  });

  it('carries the rounding remainder into the final installment', () => {
    // 1,000,000 over 3 months => ceil = 333,334; last month should be 333,332.
    const s = buildAmortisationSchedule(
      makeAdvance({ amount: 1_000_000, monthlyDeduction: 333_334, balanceRemaining: 1_000_000 }),
      '2026-01',
    );
    expect(s.rows.map(r => r.plannedDeduction)).toEqual([333_334, 333_334, 333_332]);
    expect(s.totalPlanned).toBe(1_000_000);
    expect(s.rows[2].closingBalance).toBe(0);
  });

  it('overlays actual recoveries and marks them paid', () => {
    const s = buildAmortisationSchedule(
      makeAdvance({
        totalRecovered: 300_000,
        balanceRemaining: 600_000,
        status: 'partially_recovered',
        recoveryHistory: [
          { month: '2026-02', amount: 300_000, payrollId: 'p1', date: new Date('2026-02-28') },
        ],
      }),
      '2026-03', // Feb is past, Mar is current
    );
    expect(s.rows[0].status).toBe('paid');
    expect(s.rows[0].actualDeduction).toBe(300_000);
    expect(s.rows[1].status).toBe('scheduled'); // Mar (current month) not yet recovered
    expect(s.rows[2].status).toBe('scheduled');
    expect(s.totalRecovered).toBe(300_000);
    expect(s.balanceRemaining).toBe(600_000);
  });

  it('flags an un-recovered past installment as due', () => {
    const s = buildAmortisationSchedule(makeAdvance(), '2026-06'); // all months in the past
    expect(s.rows.every(r => r.status === 'due')).toBe(true);
  });

  it('includes an off-plan actual recovery month', () => {
    const s = buildAmortisationSchedule(
      makeAdvance({
        recoveryHistory: [
          // A recovery in a month outside the 3-month plan window.
          { month: '2026-07', amount: 50_000, payrollId: 'p9', date: new Date('2026-07-28') },
        ],
      }),
      '2026-01',
    );
    expect(s.rows.map(r => r.month)).toContain('2026-07');
    const off = s.rows.find(r => r.month === '2026-07');
    expect(off?.status).toBe('paid');
  });

  it('falls back to the disbursement month when recoveryStartMonth is missing', () => {
    const s = buildAmortisationSchedule(
      makeAdvance({ recoveryStartMonth: '', disbursedAt: new Date('2026-05-10') }),
      '2026-01',
    );
    expect(s.startMonth).toBe('2026-05');
    expect(s.rows[0].month).toBe('2026-05');
  });
});
