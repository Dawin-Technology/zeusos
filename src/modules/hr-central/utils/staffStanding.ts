/**
 * Current vs former staff — the ONE rule the HR screens use to keep
 * leavers out of the way.
 *
 * A former employee is anyone in a TERMINAL status (terminated / resigned
 * / retired — `TERMINAL_EMPLOYMENT_STATUSES`). Everyone else is still on
 * the books, including `suspended` and `notice_period`: they are still
 * staff HR has to manage, so hiding them would be the bigger mistake.
 *
 * This is a DISPLAY rule. Payroll asks a different question ("were they
 * employed in THIS month", `isPayableForPeriod`) and must never be
 * rebuilt on top of this — a leaver's final part-month is paid even
 * though they are former staff today.
 *
 * Leavers are never deleted: the directory still finds them under
 * "Former staff" / "Everyone", and a picker keeps a former employee who
 * is ALREADY the saved value (an old manager, an earlier goal owner) so
 * editing a record never silently blanks a field.
 */
import type { EmploymentStatus } from '../types/employee.types';
import { isTerminalEmploymentStatus } from '../config/employee.constants';

/** Which slice of the roster a screen is showing. */
export type RosterView = 'current' | 'former' | 'all';

export const DEFAULT_ROSTER_VIEW: RosterView = 'current';

export const ROSTER_VIEW_LABELS: Record<RosterView, string> = {
  current: 'Current staff',
  former: 'Former staff',
  all: 'Everyone',
};

type HasStatus = { employmentStatus?: EmploymentStatus | string | null };

/**
 * Has this person left? A missing status is treated as CURRENT — an
 * unknown record is shown, never hidden.
 */
export function isFormerStaff(employee: HasStatus): boolean {
  return !!employee.employmentStatus && isTerminalEmploymentStatus(employee.employmentStatus);
}

export function isRosterView(value: unknown): value is RosterView {
  return value === 'current' || value === 'former' || value === 'all';
}

export function filterRoster<T extends HasStatus>(employees: readonly T[], view: RosterView): T[] {
  if (view === 'all') return [...employees];
  const wantFormer = view === 'former';
  return employees.filter((e) => isFormerStaff(e) === wantFormer);
}

export function countByStanding(employees: readonly HasStatus[]): { current: number; former: number } {
  let former = 0;
  for (const e of employees) if (isFormerStaff(e)) former++;
  return { current: employees.length - former, former };
}

/**
 * Options for a "pick a member of staff" control: current staff only,
 * plus any former employee whose id is already selected, so an existing
 * value still renders (and is not dropped on save).
 */
export function currentStaffOptions<T extends HasStatus & { id: string }>(
  employees: readonly T[],
  keepIds: ReadonlyArray<string | null | undefined> = [],
): T[] {
  const keep = new Set(keepIds.filter((id): id is string => !!id));
  return employees.filter((e) => !isFormerStaff(e) || keep.has(e.id));
}
