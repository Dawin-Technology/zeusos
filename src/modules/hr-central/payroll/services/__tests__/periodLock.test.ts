/**
 * Payroll period lock — guard tests.
 *
 * Recalculation re-reads salary as it stands today (the synthetic-contract
 * fallback has no as-of date) and overwrites each payslip in place via
 * setDoc without merge. The period lock is what stops that happening to a
 * period whose figures have already been reconciled against what was paid.
 *
 * The lock is deliberately opt-in rather than "any month in the past":
 * periods still being backfilled must stay recalculable until their numbers
 * are agreed. These tests pin that distinction.
 */
import { describe, it, expect } from 'vitest';
import { assertPeriodUnlocked } from '../payroll-batch.service';

type LockArg = Parameters<typeof assertPeriodUnlocked>[0];

function batch(overrides: Partial<LockArg> = {}): LockArg {
  return { year: 2026, month: 3, ...overrides };
}

describe('assertPeriodUnlocked', () => {
  it('allows an unlocked period', () => {
    expect(() => assertPeriodUnlocked(batch())).not.toThrow();
  });

  it('allows a period with periodLocked explicitly false', () => {
    expect(() => assertPeriodUnlocked(batch({ periodLocked: false }))).not.toThrow();
  });

  it('allows a past period that has not been locked — backfill must stay open', () => {
    // The whole point of opt-in locking: Jan 2026 is long closed on the
    // calendar, but if it is mid-backfill it must remain recalculable.
    expect(() => assertPeriodUnlocked(batch({ year: 2026, month: 1 }))).not.toThrow();
  });

  it('refuses a locked period', () => {
    expect(() => assertPeriodUnlocked(batch({ periodLocked: true }))).toThrow(/locked/i);
  });

  it('names the period in the error, zero-padded', () => {
    expect(() => assertPeriodUnlocked(batch({ month: 3, periodLocked: true }))).toThrow(/2026-03/);
  });

  it('attributes the lock to a person by name when available', () => {
    expect(() =>
      assertPeriodUnlocked(
        batch({ periodLocked: true, periodLockedBy: 'uid-123', periodLockedByName: 'Ritah' })
      )
    ).toThrow(/Ritah/);
  });

  it('falls back to the uid when no display name was recorded', () => {
    expect(() =>
      assertPeriodUnlocked(batch({ periodLocked: true, periodLockedBy: 'uid-123' }))
    ).toThrow(/uid-123/);
  });

  it('surfaces the lock reason so the error explains itself', () => {
    expect(() =>
      assertPeriodUnlocked(
        batch({ periodLocked: true, periodLockReason: 'Reconciled against bank statements' })
      )
    ).toThrow(/Reconciled against bank statements/);
  });

  it('explains why recalculation is refused, not merely that it is', () => {
    // The error is the only place a user learns that regenerating would
    // restate historical pay — worth pinning so it does not get trimmed.
    expect(() => assertPeriodUnlocked(batch({ periodLocked: true }))).toThrow(
      /today's salary figures/
    );
  });
});
