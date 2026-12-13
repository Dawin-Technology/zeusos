/**
 * Who does a payroll batch pay for a given month?
 *
 * This predicate is shared by the batch resolver and the per-employee
 * calculator gate. They must agree: a resolver that returns someone the
 * calculator then rejects turns a leaver into an `errorCount` entry
 * instead of a payslip, and a resolver that drops someone the calculator
 * would have paid loses them silently — which is exactly how terminated
 * staff disappeared from months they had already been paid for.
 */
import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  isOnPayroll,
  isPayableForPeriod,
  isTerminalWithoutRecordedExit,
  PAYABLE_EMPLOYMENT_STATUSES,
} from '../../constants/payable-statuses';
import type { Employee, EmploymentStatus } from '../../../types/employee.types';

const ts = (iso: string) => Timestamp.fromDate(new Date(iso));

function employee(
  status: EmploymentStatus,
  dates: { joining: string; lastWorking?: string },
): Parameters<typeof isPayableForPeriod>[0] {
  return {
    employmentStatus: status,
    employmentDates: {
      joiningDate: ts(dates.joining),
      ...(dates.lastWorking ? { lastWorkingDate: ts(dates.lastWorking) } : {}),
    },
  } as unknown as Employee;
}

describe('isPayableForPeriod', () => {
  it('never pays a consultant through payroll — their fee is a payable with WHT', () => {
    const consultant = { ...employee('active', { joining: '2026-10-01' }), employmentType: 'consultant' } as Employee;
    expect(isPayableForPeriod(consultant, 2026, 10)).toBe(false);
    expect(isOnPayroll(consultant)).toBe(false);
    expect(isOnPayroll({ employmentType: 'contract' })).toBe(true);
    expect(isOnPayroll({})).toBe(true);
  });

  it('pays every currently-payable status', () => {
    for (const status of PAYABLE_EMPLOYMENT_STATUSES) {
      expect(isPayableForPeriod(employee(status, { joining: '2024-01-01' }), 2026, 5)).toBe(true);
    }
  });

  it('pays a terminated employee for the month they left in', () => {
    const leaver = employee('terminated', { joining: '2024-01-01', lastWorking: '2026-03-12' });
    expect(isPayableForPeriod(leaver, 2026, 3)).toBe(true);
  });

  it('pays a terminated employee for every month before they left', () => {
    const leaver = employee('terminated', { joining: '2024-01-01', lastWorking: '2026-03-12' });
    expect(isPayableForPeriod(leaver, 2026, 1)).toBe(true);
    expect(isPayableForPeriod(leaver, 2025, 11)).toBe(true);
  });

  it('does not pay a terminated employee after they left', () => {
    const leaver = employee('terminated', { joining: '2024-01-01', lastWorking: '2026-03-12' });
    expect(isPayableForPeriod(leaver, 2026, 4)).toBe(false);
  });

  it('treats resigned and retired the same as terminated', () => {
    for (const status of ['resigned', 'retired'] as EmploymentStatus[]) {
      const leaver = employee(status, { joining: '2024-01-01', lastWorking: '2026-03-12' });
      expect(isPayableForPeriod(leaver, 2026, 3)).toBe(true);
      expect(isPayableForPeriod(leaver, 2026, 4)).toBe(false);
    }
  });

  it('still excludes suspended and notice_period, unchanged', () => {
    // Deliberately preserved: opening the period question up must not
    // quietly start paying statuses that were never paid before.
    for (const status of ['suspended', 'notice_period'] as EmploymentStatus[]) {
      expect(isPayableForPeriod(employee(status, { joining: '2024-01-01' }), 2026, 5)).toBe(false);
    }
  });

  it('does not pay anyone for a month before they joined', () => {
    expect(isPayableForPeriod(employee('active', { joining: '2026-04-10' }), 2026, 3)).toBe(false);
    expect(isPayableForPeriod(employee('active', { joining: '2026-04-10' }), 2026, 4)).toBe(true);
  });

  it('does not pay a reinstated employee for their break in service', () => {
    const reinstated = {
      employmentStatus: 'active',
      employmentDates: { joiningDate: ts('2024-06-01') },
      employmentPeriods: [
        { id: 'period-1', startDate: ts('2024-06-01'), endDate: ts('2026-03-12') },
        { id: 'period-2', startDate: ts('2026-08-01') },
      ],
    } as unknown as Employee;

    expect(isPayableForPeriod(reinstated, 2026, 3)).toBe(true);
    expect(isPayableForPeriod(reinstated, 2026, 5)).toBe(false);
    expect(isPayableForPeriod(reinstated, 2026, 8)).toBe(true);
  });

  describe('a leaver whose exit was never recorded', () => {
    // The shape that produced "Calculated 15 of 21 employees, 6 failed"
    // on PAY-DAW-202608-01: six imported ex-staff stubs, status
    // `terminated`, a placeholder joining date and NO last working day.
    // Their synthesised stint is open-ended, which used to read as
    // "employed forever" — so every batch enumerated them and each one
    // failed on "No active contract found".
    const unrecorded = employee('terminated', { joining: '2023-01-01' });

    it('is never payable, for any month', () => {
      expect(isPayableForPeriod(unrecorded, 2026, 8)).toBe(false);
      expect(isPayableForPeriod(unrecorded, 2024, 6)).toBe(false);
      expect(isPayableForPeriod(unrecorded, 2023, 1)).toBe(false);
    });

    it('applies to every terminal status', () => {
      for (const status of ['terminated', 'resigned', 'retired'] as EmploymentStatus[]) {
        expect(isPayableForPeriod(employee(status, { joining: '2023-01-01' }), 2026, 8)).toBe(false);
      }
    });

    it('is named so the resolver can warn about it', () => {
      expect(isTerminalWithoutRecordedExit(unrecorded)).toBe(true);
      expect(
        isTerminalWithoutRecordedExit(employee('terminated', { joining: '2023-01-01', lastWorking: '2024-12-31' })),
      ).toBe(false);
      // Active staff have an open stint by definition — not an unrecorded exit.
      expect(isTerminalWithoutRecordedExit(employee('active', { joining: '2023-01-01' }))).toBe(false);
    });

    it('becomes payable for the months worked once the exit date is recorded', () => {
      // The 2026-09-02 backfill closed the stubs' stints; the August
      // 2026 batch then regenerated clean (15 of 15) without a code change.
      // Pin both halves: months up to the exit pay, months after do not.
      const recorded = employee('terminated', { joining: '2023-01-01', lastWorking: '2024-12-31' });
      expect(isPayableForPeriod(recorded, 2024, 12)).toBe(true);
      expect(isPayableForPeriod(recorded, 2024, 6)).toBe(true);
      expect(isPayableForPeriod(recorded, 2025, 1)).toBe(false);
      expect(isPayableForPeriod(recorded, 2026, 8)).toBe(false);
    });

    it('does not let a terminal status ride on an open stint after a closed one', () => {
      // Reinstated then terminated again, but the second exit was never
      // recorded: the closed stint still pays its own months, the open
      // one vouches for nothing.
      const twice = {
        employmentStatus: 'terminated',
        employmentDates: { joiningDate: ts('2024-06-01') },
        employmentPeriods: [
          { id: 'period-1', startDate: ts('2024-06-01'), endDate: ts('2026-03-12') },
          { id: 'period-2', startDate: ts('2026-08-01') },
        ],
      } as unknown as Employee;

      expect(isPayableForPeriod(twice, 2026, 3)).toBe(true);
      expect(isPayableForPeriod(twice, 2026, 8)).toBe(false);
      expect(isTerminalWithoutRecordedExit(twice)).toBe(true);
    });
  });
});
