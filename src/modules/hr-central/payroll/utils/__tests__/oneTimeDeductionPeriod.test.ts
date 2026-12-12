import { describe, it, expect } from 'vitest';
import { oneTimeDeductionPeriod } from '../oneTimeDeductionPeriod';

describe('oneTimeDeductionPeriod', () => {
  it('reads effectivePeriod first', () => {
    expect(oneTimeDeductionPeriod({ effectivePeriod: '2026-09', startMonth: '2026-10' })).toBe('2026-09');
  });

  it('falls back to startMonth — the August 2026 penalties were saved with only that', () => {
    expect(oneTimeDeductionPeriod({ startMonth: '2026-08' })).toBe('2026-08');
    expect(oneTimeDeductionPeriod({ effectivePeriod: null, startMonth: '2026-08' })).toBe('2026-08');
  });

  it('has no period when neither is a month', () => {
    expect(oneTimeDeductionPeriod({})).toBeUndefined();
    expect(oneTimeDeductionPeriod({ effectivePeriod: 'August' })).toBeUndefined();
  });
});
