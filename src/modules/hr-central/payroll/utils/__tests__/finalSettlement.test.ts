/**
 * Final settlement tests.
 *
 * Two properties matter more than the arithmetic:
 *   - a missing leave balance must be REPORTABLE, never a silent zero;
 *   - a recovery that could not be taken must be REPORTABLE, never a
 *     silent write-off.
 * Both are the difference between a wrong number and an invisible one.
 */
import { describe, it, expect } from 'vitest';
import {
  computeLeaveEncashment,
  computeExitRecoveries,
  summariseFinalSettlement,
  isLeaveDaysMissing,
  describeLeaveDaysSource,
  type RecoverableBalance,
} from '../finalSettlement';

const BASIC = 1_158_167;

describe('computeLeaveEncashment', () => {
  it('values a day at basic ÷ the employee’s own scheduled working days', () => {
    // Default schedule: 22 scheduled days in the month.
    const office = computeLeaveEncashment({ days: 10, basicSalary: BASIC, scheduledWorkingDays: 22 });
    expect(office.dailyRate).toBe(Math.round(BASIC / 22)); // 52,644
    expect(office.amount).toBe(Math.round((BASIC / 22) * 10)); // 526,440
  });

  it('gives a six-day schedule a lower day rate for the same salary', () => {
    // 26 scheduled days (Mon–Sat with Saturday half-days) spreads the same
    // salary across more days. This is the consequence of the chosen basis
    // and it must be visible, not surprising.
    const sixDay = computeLeaveEncashment({ days: 10, basicSalary: BASIC, scheduledWorkingDays: 26 });
    const office = computeLeaveEncashment({ days: 10, basicSalary: BASIC, scheduledWorkingDays: 22 });
    expect(sixDay.amount).toBeLessThan(office.amount);
    expect(sixDay.dailyRate).toBe(Math.round(BASIC / 26)); // 44,545
  });

  it('handles half-days', () => {
    const r = computeLeaveEncashment({ days: 7.5, basicSalary: BASIC, scheduledWorkingDays: 22 });
    expect(r.amount).toBe(Math.round((BASIC / 22) * 7.5));
    expect(r.basis).toContain('7.5 days');
  });

  it('reports "unavailable" when no days were supplied — NOT zero owed', () => {
    const r = computeLeaveEncashment({ days: undefined, basicSalary: BASIC, scheduledWorkingDays: 22 });
    expect(r.source).toBe('unavailable');
    expect(isLeaveDaysMissing(r)).toBe(true);
    expect(r.amount).toBe(0);
  });

  it('distinguishes "genuinely zero days" from "nobody told us"', () => {
    // This is the whole point. Both pay 0, and they must not look alike.
    const confirmedNone = computeLeaveEncashment({ days: 0, basicSalary: BASIC, scheduledWorkingDays: 22 });
    const unknown = computeLeaveEncashment({ days: null, basicSalary: BASIC, scheduledWorkingDays: 22 });

    expect(confirmedNone.amount).toBe(0);
    expect(unknown.amount).toBe(0);
    expect(isLeaveDaysMissing(confirmedNone)).toBe(false);
    expect(isLeaveDaysMissing(unknown)).toBe(true);
  });

  it('refuses to divide by a missing schedule rather than emitting Infinity', () => {
    const r = computeLeaveEncashment({ days: 10, basicSalary: BASIC, scheduledWorkingDays: 0 });
    expect(Number.isFinite(r.dailyRate)).toBe(true);
    expect(r.dailyRate).toBe(0);
    expect(r.amount).toBe(0);
    expect(r.basis).toMatch(/unavailable/i);
  });

  it('refuses to encash against a missing salary', () => {
    const r = computeLeaveEncashment({ days: 10, basicSalary: 0, scheduledWorkingDays: 22 });
    expect(r.amount).toBe(0);
  });

  it('treats negative days as zero rather than paying a negative amount', () => {
    const r = computeLeaveEncashment({ days: -5, basicSalary: BASIC, scheduledWorkingDays: 22 });
    expect(r.amount).toBe(0);
    expect(r.days).toBe(0);
  });

  it('describes every source', () => {
    for (const s of ['manual', 'balance', 'unavailable'] as const) {
      expect(describeLeaveDaysSource(s).length).toBeGreaterThan(10);
    }
  });
});

describe('computeExitRecoveries', () => {
  const advance = (over: Partial<RecoverableBalance> = {}): RecoverableBalance => ({
    id: 'adv-1',
    type: 'advance',
    description: 'Salary Advance Recovery',
    balanceRemaining: 300_000,
    instalment: 50_000,
    ...over,
  });

  it('takes the WHOLE balance, not the monthly instalment', () => {
    const r = computeExitRecoveries([advance()], 1_000_000);
    expect(r.lines[0].recovered).toBe(300_000);
    expect(r.lines[0].residual).toBe(0);
    expect(r.capped).toBe(false);
  });

  it('never recovers more than the pay available', () => {
    const r = computeExitRecoveries([advance()], 120_000);
    expect(r.lines[0].recovered).toBe(120_000);
    expect(r.lines[0].residual).toBe(180_000);
    expect(r.capped).toBe(true);
  });

  it('never produces a negative recovery when there is no pay left', () => {
    const r = computeExitRecoveries([advance()], 0);
    expect(r.lines[0].recovered).toBe(0);
    expect(r.lines[0].residual).toBe(300_000);
  });

  it('treats negative available pay as zero', () => {
    const r = computeExitRecoveries([advance()], -50_000);
    expect(r.lines[0].recovered).toBe(0);
  });

  it('clears balances in order and reports what did not fit', () => {
    const r = computeExitRecoveries(
      [
        advance({ id: 'a', description: 'Advance A', balanceRemaining: 200_000 }),
        advance({ id: 'b', description: 'Advance B', balanceRemaining: 150_000 }),
        advance({ id: 'c', description: 'Loan C', type: 'loan', balanceRemaining: 100_000 }),
      ],
      260_000,
    );

    // Fully clears A, part-pays B, nothing for C — a shorter true list of
    // open debts than part-paying all three.
    expect(r.lines.map((l) => l.recovered)).toEqual([200_000, 60_000, 0]);
    expect(r.lines.map((l) => l.residual)).toEqual([0, 90_000, 100_000]);
    expect(r.totalRecovered).toBe(260_000);
    expect(r.totalResidual).toBe(190_000);
    expect(r.totalOutstanding).toBe(450_000);
  });

  it('handles an empty balance list', () => {
    const r = computeExitRecoveries([], 500_000);
    expect(r.totalRecovered).toBe(0);
    expect(r.capped).toBe(false);
  });
});

describe('summariseFinalSettlement', () => {
  const enc = (days: number | null) =>
    computeLeaveEncashment({ days, basicSalary: BASIC, scheduledWorkingDays: 22 });

  it('warns loudly when leave days were never provided', () => {
    const s = summariseFinalSettlement(enc(null), computeExitRecoveries([], 0));
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toMatch(/has NOT been paid/);
  });

  it('stays silent when HR confirmed zero days', () => {
    const s = summariseFinalSettlement(enc(0), computeExitRecoveries([], 0));
    expect(s.warnings).toEqual([]);
  });

  it('names the balances that could not be recovered, with the amount', () => {
    const recoveries = computeExitRecoveries(
      [
        { id: 'a', type: 'advance', description: 'Salary Advance', balanceRemaining: 300_000, instalment: 50_000 },
        { id: 'b', type: 'loan', description: 'Staff Loan', balanceRemaining: 200_000, instalment: 40_000 },
      ],
      100_000,
    );
    const s = summariseFinalSettlement(enc(5), recoveries);

    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain('400,000');
    expect(s.warnings[0]).toContain('Salary Advance');
    expect(s.warnings[0]).toContain('Staff Loan');
    expect(s.warnings[0]).toMatch(/debt to recover separately/);
  });

  it('is warning-free when everything settles cleanly', () => {
    const recoveries = computeExitRecoveries(
      [{ id: 'a', type: 'advance', description: 'Salary Advance', balanceRemaining: 100_000, instalment: 50_000 }],
      500_000,
    );
    expect(summariseFinalSettlement(enc(10), recoveries).warnings).toEqual([]);
  });
});
