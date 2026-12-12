import { describe, it, expect } from 'vitest';
import { computeMonthEmploymentDays } from '../monthProration';

const d = (iso: string) => new Date(`${iso}T00:00:00`);
// Local calendar date — toISOString() would shift a local midnight to the
// previous day in any zone east of UTC.
const iso = (x?: Date) =>
  x ? `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` : undefined;

describe('computeMonthEmploymentDays — every stint in the month counts', () => {
  it('terminated on the 14th and reinstated on the 17th = 29 of 31 days (Shafiq, Aug 2026)', () => {
    const employee = {
      employmentPeriods: [
        { id: 'p1', startDate: d('2025-06-02'), endDate: d('2026-08-14'), endStatus: 'terminated' },
        { id: 'p2', startDate: d('2026-08-17') },
      ],
    } as any;
    const r = computeMonthEmploymentDays(employee, 2026, 8);
    expect(r).toMatchObject({ totalDays: 31, workedDays: 29, stintCount: 2 });
    // Day 1 is covered by the first stint and day 31 by the second, so the
    // month is neither a joining nor an exit — it is a gap in the middle.
    expect(r.effectiveFrom).toBeUndefined();
    expect(r.effectiveTo).toBeUndefined();
  });

  it('a mid-month joiner is paid from the joining date (unchanged)', () => {
    const r = computeMonthEmploymentDays({ employmentDates: { joiningDate: d('2026-08-17') } } as any, 2026, 8);
    expect(r.workedDays).toBe(15);
    expect(iso(r.effectiveFrom)).toBe('2026-08-17');
    expect(r.effectiveTo).toBeUndefined();
  });

  it("a leaver's final month stops at the last working day (unchanged)", () => {
    const r = computeMonthEmploymentDays(
      { employmentDates: { joiningDate: d('2024-01-01'), lastWorkingDate: d('2026-08-14') } } as any,
      2026,
      8,
    );
    expect(r.workedDays).toBe(14);
    expect(r.effectiveFrom).toBeUndefined();
    expect(iso(r.effectiveTo)).toBe('2026-08-14');
  });

  it('a full month is the full month', () => {
    const r = computeMonthEmploymentDays({ employmentDates: { joiningDate: d('2024-01-01') } } as any, 2026, 9);
    expect(r).toMatchObject({ totalDays: 30, workedDays: 30 });
  });

  it('join and leave inside one month = the days between', () => {
    const r = computeMonthEmploymentDays(
      { employmentDates: { joiningDate: d('2026-08-05'), lastWorkingDate: d('2026-08-20') } } as any,
      2026,
      8,
    );
    expect(r.workedDays).toBe(16);
    expect(iso(r.effectiveFrom)).toBe('2026-08-05');
    expect(iso(r.effectiveTo)).toBe('2026-08-20');
  });

  it('an open-ended legacy record (unparseable dates) is a full month, never zero', () => {
    const r = computeMonthEmploymentDays({ employmentDates: { joiningDate: 'garbage' } } as any, 2026, 8);
    expect(r.workedDays).toBe(31);
  });

  it('overlapping stints never count a day twice', () => {
    const employee = {
      employmentPeriods: [
        { id: 'p1', startDate: d('2026-08-01'), endDate: d('2026-08-20') },
        { id: 'p2', startDate: d('2026-08-15') },
      ],
    } as any;
    expect(computeMonthEmploymentDays(employee, 2026, 8).workedDays).toBe(31);
  });
});
