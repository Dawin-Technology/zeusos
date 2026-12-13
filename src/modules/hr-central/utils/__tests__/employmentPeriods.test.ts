/**
 * Employment-period resolution tests.
 *
 * The scenario that drove this module: someone terminated on 12 March
 * 2026 and reinstated on 1 August 2026. March must stay payable and
 * prorated to the 12th; April–July must not be payable at all; August
 * must prorate from the 1st of the NEW period, not from the original
 * joining date years earlier.
 */
import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  resolveEmploymentPeriods,
  getEmploymentPeriodForMonth,
  getEmploymentPeriodsForMonth,
  wasEmployedDuringMonth,
  getCurrentEmploymentPeriod,
  getTotalServiceDays,
  type EmploymentPeriodSource,
} from '../employmentPeriods';

const ts = (iso: string) => Timestamp.fromDate(new Date(iso));

/** A record written before service history existed. */
function legacyEmployee(joining: string, lastWorking?: string): EmploymentPeriodSource {
  return {
    employmentDates: {
      joiningDate: ts(joining),
      ...(lastWorking ? { lastWorkingDate: ts(lastWorking) } : {}),
    },
  } as EmploymentPeriodSource;
}

/** Terminated 12 Mar 2026, back 1 Aug 2026. */
function reinstatedEmployee(): EmploymentPeriodSource {
  return {
    employmentDates: { joiningDate: ts('2024-06-01') },
    employmentPeriods: [
      {
        id: 'period-1',
        startDate: ts('2024-06-01'),
        endDate: ts('2026-03-12'),
        exitDate: ts('2026-03-12'),
        endStatus: 'terminated',
      },
      { id: 'period-2', startDate: ts('2026-08-01') },
    ],
  } as EmploymentPeriodSource;
}

describe('resolveEmploymentPeriods', () => {
  it('synthesises one open period for a record with no history', () => {
    const periods = resolveEmploymentPeriods(legacyEmployee('2025-01-15'));
    expect(periods).toHaveLength(1);
    expect(periods[0].isLegacy).toBe(true);
    expect(periods[0].start?.toISOString().slice(0, 10)).toBe('2025-01-15');
    expect(periods[0].end).toBeNull();
  });

  it('closes the synthesised period at the last working day', () => {
    const periods = resolveEmploymentPeriods(legacyEmployee('2025-01-15', '2026-03-12'));
    expect(periods[0].end?.toISOString().slice(0, 10)).toBe('2026-03-12');
  });

  it('treats an unparseable joining date as unbounded, not as never-employed', () => {
    // 15 of 17 live records store this field as a plain {seconds} map; a
    // shape we cannot parse must not silently unpay someone.
    const employee = {
      employmentDates: { joiningDate: { nope: true } },
    } as unknown as EmploymentPeriodSource;

    expect(resolveEmploymentPeriods(employee)[0].start).toBeNull();
    expect(wasEmployedDuringMonth(employee, 2026, 5)).toBe(true);
  });

  it('reads a plain {seconds, nanoseconds} map', () => {
    const employee = {
      employmentDates: {
        joiningDate: { seconds: Math.floor(new Date('2025-04-10').getTime() / 1000), nanoseconds: 0 },
      },
    } as unknown as EmploymentPeriodSource;

    expect(resolveEmploymentPeriods(employee)[0].start?.toISOString().slice(0, 10)).toBe('2025-04-10');
  });

  it('sorts stored periods oldest first regardless of write order', () => {
    const employee = {
      employmentDates: { joiningDate: ts('2024-06-01') },
      employmentPeriods: [
        { id: 'b', startDate: ts('2026-08-01') },
        { id: 'a', startDate: ts('2024-06-01'), endDate: ts('2026-03-12') },
      ],
    } as EmploymentPeriodSource;

    expect(resolveEmploymentPeriods(employee).map(p => p.id)).toEqual(['a', 'b']);
  });
});

describe('wasEmployedDuringMonth', () => {
  const employee = reinstatedEmployee();

  it('covers a full month inside the first stint', () => {
    expect(wasEmployedDuringMonth(employee, 2026, 1)).toBe(true);
  });

  it('covers the exit month — the final part-month is still payable', () => {
    expect(wasEmployedDuringMonth(employee, 2026, 3)).toBe(true);
  });

  it('excludes every month in the break in service', () => {
    expect(wasEmployedDuringMonth(employee, 2026, 4)).toBe(false);
    expect(wasEmployedDuringMonth(employee, 2026, 5)).toBe(false);
    expect(wasEmployedDuringMonth(employee, 2026, 7)).toBe(false);
  });

  it('covers the return month and everything after it', () => {
    expect(wasEmployedDuringMonth(employee, 2026, 8)).toBe(true);
    expect(wasEmployedDuringMonth(employee, 2027, 2)).toBe(true);
  });

  it('excludes months before the employee ever joined', () => {
    expect(wasEmployedDuringMonth(employee, 2024, 5)).toBe(false);
  });
});

describe('getEmploymentPeriodForMonth', () => {
  it('gives the exit month a period that ends on the last working day', () => {
    const period = getEmploymentPeriodForMonth(reinstatedEmployee(), 2026, 3);
    expect(period?.end?.toISOString().slice(0, 10)).toBe('2026-03-12');
  });

  it('gives the return month a period starting on the return date', () => {
    // The proration bug this prevents: reading the ORIGINAL joining date
    // here pays a full August to someone who started back on the 1st of
    // a later month, or a full month to someone returning mid-month.
    const period = getEmploymentPeriodForMonth(reinstatedEmployee(), 2026, 8);
    expect(period?.start?.toISOString().slice(0, 10)).toBe('2026-08-01');
    expect(period?.end).toBeNull();
  });

  it('returns null for a month inside the break', () => {
    expect(getEmploymentPeriodForMonth(reinstatedEmployee(), 2026, 6)).toBeNull();
  });

  it('prefers the later stint when both touch the same month', () => {
    const sameMonth = {
      employmentDates: { joiningDate: ts('2024-06-01') },
      employmentPeriods: [
        { id: 'period-1', startDate: ts('2024-06-01'), endDate: ts('2026-03-05') },
        { id: 'period-2', startDate: ts('2026-03-20') },
      ],
    } as EmploymentPeriodSource;

    expect(getEmploymentPeriodsForMonth(sameMonth, 2026, 3)).toHaveLength(2);
    expect(getEmploymentPeriodForMonth(sameMonth, 2026, 3)?.id).toBe('period-2');
  });

  it('counts an exit on the last day of the month', () => {
    const employee = legacyEmployee('2025-01-01', '2026-03-31');
    expect(wasEmployedDuringMonth(employee, 2026, 3)).toBe(true);
    expect(wasEmployedDuringMonth(employee, 2026, 4)).toBe(false);
  });
});

describe('getCurrentEmploymentPeriod', () => {
  it('is the open stint after a reinstatement', () => {
    expect(getCurrentEmploymentPeriod(reinstatedEmployee())?.id).toBe('period-2');
  });

  it('is null while the employee is terminated', () => {
    const terminated = {
      employmentDates: { joiningDate: ts('2024-06-01') },
      employmentPeriods: [
        { id: 'period-1', startDate: ts('2024-06-01'), endDate: ts('2026-03-12') },
      ],
    } as EmploymentPeriodSource;

    expect(getCurrentEmploymentPeriod(terminated)).toBeNull();
  });
});

describe('getTotalServiceDays', () => {
  it('excludes the break from total service', () => {
    const asOf = new Date('2026-08-31');
    const days = getTotalServiceDays(reinstatedEmployee(), asOf);
    // 2024-06-01 → 2026-03-12 is 650 days inclusive; 2026-08-01 → 08-31 is 31.
    expect(days).toBe(650 + 31);
  });

  it('ignores periods that start after the as-of date', () => {
    const days = getTotalServiceDays(reinstatedEmployee(), new Date('2026-05-31'));
    expect(days).toBe(650);
  });
});
