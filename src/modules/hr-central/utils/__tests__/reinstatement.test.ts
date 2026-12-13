/**
 * Reinstatement planner tests.
 *
 * The property under test throughout: reinstating must not change what
 * the employee's PAST looks like to payroll. The stint that ended keeps
 * its dates, so every month it covered still resolves — and still
 * prorates — exactly as it did before the return.
 */
import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  buildReinstatementPlan,
  validateReinstatement,
  isTerminalStatus,
  type ReinstatementSubject,
} from '../reinstatement';
import { getEmploymentPeriodForMonth, wasEmployedDuringMonth } from '../employmentPeriods';
import type { ReinstateEmployeeInput } from '../../types/employee.types';

const ts = (iso: string) => Timestamp.fromDate(new Date(iso));

/**
 * Compare a Timestamp by its instant. `toEqual` on two Timestamps
 * reports "no visual difference" and still fails — the class carries
 * private fields — so asserting on the instant is both correct and
 * readable when it breaks.
 */
const expectTs = (value: unknown, iso: string) =>
  expect((value as Timestamp | undefined)?.toDate().toISOString()).toBe(new Date(iso).toISOString());
const CONTEXT = { now: new Date('2026-07-20T09:00:00Z'), performedBy: 'user-1' };

/** Terminated with service history recorded (the post-fix shape). */
function terminatedWithHistory(): ReinstatementSubject {
  return {
    employmentStatus: 'terminated',
    employmentType: 'permanent',
    terminationReason: 'redundancy',
    terminationNotes: 'Project wound down',
    employmentDates: {
      joiningDate: ts('2024-06-01'),
      exitDate: ts('2026-03-12'),
      lastWorkingDate: ts('2026-03-12'),
    },
    employmentPeriods: [
      {
        id: 'period-1',
        startDate: ts('2024-06-01'),
        endDate: ts('2026-03-12'),
        exitDate: ts('2026-03-12'),
        endStatus: 'terminated',
        endReason: 'redundancy',
      },
    ],
    customFields: { basicSalary: 1_158_167 },
  } as ReinstatementSubject;
}

/** Terminated before service history existed — no periods array at all. */
function terminatedLegacy(): ReinstatementSubject {
  return {
    employmentStatus: 'resigned',
    employmentType: 'permanent',
    terminationReason: 'resignation',
    employmentDates: {
      joiningDate: ts('2024-06-01'),
      exitDate: ts('2026-03-12'),
      lastWorkingDate: ts('2026-03-12'),
    },
    customFields: { basicSalary: 1_158_167 },
  } as ReinstatementSubject;
}

const INPUT: ReinstateEmployeeInput = {
  employeeId: 'emp-1',
  reinstatementDate: '2026-08-01T00:00:00.000Z',
  newStatus: 'active',
  serviceContinuity: 'continuous',
  reason: 'Rehired for the fabrication team',
};

describe('isTerminalStatus', () => {
  it('covers all three exit statuses and nothing else', () => {
    expect(isTerminalStatus('terminated')).toBe(true);
    expect(isTerminalStatus('resigned')).toBe(true);
    expect(isTerminalStatus('retired')).toBe(true);
    expect(isTerminalStatus('suspended')).toBe(false);
    expect(isTerminalStatus('on_leave')).toBe(false);
  });
});

describe('validateReinstatement', () => {
  it('accepts a return after the last working day', () => {
    expect(validateReinstatement(terminatedWithHistory(), INPUT)).toEqual([]);
  });

  it('rejects an employee who has not left', () => {
    const active = { ...terminatedWithHistory(), employmentStatus: 'active' } as ReinstatementSubject;
    expect(validateReinstatement(active, INPUT)[0]).toMatch(/Only a terminated/);
  });

  it('rejects a return dated before the exit — overlapping stints', () => {
    const errors = validateReinstatement(terminatedWithHistory(), {
      ...INPUT,
      reinstatementDate: '2026-02-01T00:00:00.000Z',
    });
    expect(errors[0]).toMatch(/must be after the last working day/);
  });

  it('rejects a return dated ON the last working day', () => {
    const errors = validateReinstatement(terminatedWithHistory(), {
      ...INPUT,
      reinstatementDate: '2026-03-12T00:00:00.000Z',
    });
    expect(errors).toHaveLength(1);
  });

  it('reads the last working day from the most recent period, not the last closed one', () => {
    // Someone reinstated once and terminated again: the newest period
    // carries the relevant exit. Scanning for "the last period with an
    // end date" would find the 2026 exit and wrongly allow a return
    // dated between the two.
    const twiceTerminated = {
      ...terminatedWithHistory(),
      employmentDates: {
        joiningDate: ts('2024-06-01'),
        exitDate: ts('2027-05-10'),
        lastWorkingDate: ts('2027-05-10'),
      },
      employmentPeriods: [
        { id: 'period-1', startDate: ts('2024-06-01'), endDate: ts('2026-03-12') },
        { id: 'period-2', startDate: ts('2026-08-01'), endDate: ts('2027-05-10') },
      ],
    } as ReinstatementSubject;

    expect(
      validateReinstatement(twiceTerminated, { ...INPUT, reinstatementDate: '2026-09-01T00:00:00.000Z' })
    ).toHaveLength(1);
    expect(
      validateReinstatement(twiceTerminated, { ...INPUT, reinstatementDate: '2027-06-01T00:00:00.000Z' })
    ).toEqual([]);
  });
});

describe('buildReinstatementPlan', () => {
  it('opens a new period without touching the closed one', () => {
    const plan = buildReinstatementPlan(terminatedWithHistory(), INPUT, CONTEXT);

    expect(plan.periods).toHaveLength(2);
    expectTs(plan.closedPeriod.endDate, '2026-03-12');
    expect(plan.closedPeriod.endStatus).toBe('terminated');
    expectTs(plan.newPeriod.startDate, '2026-08-01');
    expect(plan.newPeriod.endDate).toBeUndefined();
    expect(plan.newPeriod.reinstatement?.previousStatus).toBe('terminated');
  });

  it('keeps every past month resolving exactly as before', () => {
    const before = terminatedWithHistory();
    const plan = buildReinstatementPlan(before, INPUT, CONTEXT);
    const after = {
      ...before,
      ...(plan.updates as Partial<ReinstatementSubject>),
    } as ReinstatementSubject;

    // The exit month still ends on the 12th — this is what stops a
    // regenerated March from paying a full month.
    expect(getEmploymentPeriodForMonth(after, 2026, 3)?.end?.toISOString().slice(0, 10))
      .toBe('2026-03-12');
    expect(wasEmployedDuringMonth(after, 2026, 1)).toBe(true);
    // The break stays unpayable in both directions.
    expect(wasEmployedDuringMonth(after, 2026, 5)).toBe(false);
    // And the return month prorates from the return date.
    expect(getEmploymentPeriodForMonth(after, 2026, 8)?.start?.toISOString().slice(0, 10))
      .toBe('2026-08-01');
  });

  it('materialises the closed period for a record with no service history', () => {
    const plan = buildReinstatementPlan(terminatedLegacy(), INPUT, CONTEXT);

    expect(plan.periods).toHaveLength(2);
    expectTs(plan.closedPeriod.startDate, '2024-06-01');
    expectTs(plan.closedPeriod.endDate, '2026-03-12');
    expect(plan.closedPeriod.endStatus).toBe('resigned');
    expect(plan.closedPeriod.endReason).toBe('resignation');
  });

  it('clears the exit dates from the live record but keeps them on the period', () => {
    const plan = buildReinstatementPlan(terminatedWithHistory(), INPUT, CONTEXT);
    const dates = plan.updates.employmentDates as Record<string, unknown>;

    expect(dates.exitDate).toBeUndefined();
    expect(dates.lastWorkingDate).toBeUndefined();
    expectTs(plan.closedPeriod.exitDate, '2026-03-12');
  });

  it('removes the termination reason rather than leaving it stale', () => {
    const plan = buildReinstatementPlan(terminatedWithHistory(), INPUT, CONTEXT);
    expect(plan.clearFields).toEqual(['terminationReason', 'terminationNotes']);
  });

  it('keeps the original joining date under continuous service', () => {
    const plan = buildReinstatementPlan(terminatedWithHistory(), INPUT, CONTEXT);
    const dates = plan.updates.employmentDates as Record<string, unknown>;
    expectTs(dates.joiningDate, '2024-06-01');
  });

  it('moves the joining date to the return date on a break in service', () => {
    const plan = buildReinstatementPlan(
      terminatedWithHistory(),
      { ...INPUT, serviceContinuity: 'break_in_service' },
      CONTEXT,
    );
    const dates = plan.updates.employmentDates as Record<string, unknown>;
    expectTs(dates.joiningDate, '2026-08-01');
  });

  it('does not restore the login unless asked', () => {
    const withAccess = {
      ...terminatedWithHistory(),
      systemAccess: { isActive: false, userId: 'uid-1' },
    } as ReinstatementSubject;

    expect(buildReinstatementPlan(withAccess, INPUT, CONTEXT).updates.systemAccess)
      .toBeUndefined();
    expect(
      buildReinstatementPlan(withAccess, { ...INPUT, restoreSystemAccess: true }, CONTEXT)
        .updates.systemAccess,
    ).toMatchObject({ isActive: true, userId: 'uid-1' });
  });

  it('keeps the previous salary unless a new one is given', () => {
    expect(buildReinstatementPlan(terminatedWithHistory(), INPUT, CONTEXT).updates.customFields)
      .toBeUndefined();

    const raised = buildReinstatementPlan(
      terminatedWithHistory(),
      { ...INPUT, basicSalary: 1_400_000 },
      CONTEXT,
    );
    expect(raised.updates.customFields).toMatchObject({ basicSalary: 1_400_000 });
  });

  it('stamps a probation start when returning on probation', () => {
    const plan = buildReinstatementPlan(
      terminatedWithHistory(),
      { ...INPUT, newStatus: 'probation' },
      CONTEXT,
    );
    const dates = plan.updates.employmentDates as Record<string, unknown>;
    expect(plan.updates.employmentStatus).toBe('probation');
    expectTs(dates.probationStartDate, '2026-08-01');
  });

  it('refuses to build a plan for an invalid reinstatement', () => {
    const active = { ...terminatedWithHistory(), employmentStatus: 'active' } as ReinstatementSubject;
    expect(() => buildReinstatementPlan(active, INPUT, CONTEXT)).toThrow(/Only a terminated/);
  });

  it('supports a second reinstatement', () => {
    const first = terminatedWithHistory();
    const plan1 = buildReinstatementPlan(first, INPUT, CONTEXT);

    // Terminated again, this time with the period closed in place.
    const secondTermination = {
      ...first,
      employmentStatus: 'terminated',
      employmentDates: {
        joiningDate: ts('2024-06-01'),
        exitDate: ts('2027-05-10'),
        lastWorkingDate: ts('2027-05-10'),
      },
      employmentPeriods: plan1.periods.map((p, i) =>
        i === plan1.periods.length - 1
          ? { ...p, endDate: ts('2027-05-10'), exitDate: ts('2027-05-10'), endStatus: 'terminated' as const }
          : p,
      ),
    } as ReinstatementSubject;

    const plan2 = buildReinstatementPlan(
      secondTermination,
      { ...INPUT, reinstatementDate: '2027-09-01T00:00:00.000Z' },
      CONTEXT,
    );

    expect(plan2.periods).toHaveLength(3);
    expect(plan2.periods.map(p => p.id)).toEqual(['period-1', 'period-2', 'period-3']);
  });
});
