import { describe, it, expect } from 'vitest';
import {
  countByStanding,
  currentStaffOptions,
  filterRoster,
  isFormerStaff,
  isRosterView,
} from '../staffStanding';

const people = [
  { id: 'a', employmentStatus: 'active' },
  { id: 'p', employmentStatus: 'probation' },
  { id: 'l', employmentStatus: 'on_leave' },
  { id: 's', employmentStatus: 'suspended' },
  { id: 'n', employmentStatus: 'notice_period' },
  { id: 't', employmentStatus: 'terminated' },
  { id: 'r', employmentStatus: 'resigned' },
  { id: 'x', employmentStatus: 'retired' },
] as const;

const ids = (list: ReadonlyArray<{ id: string }>) => list.map((e) => e.id);

describe('staff standing', () => {
  it('former = exactly the terminal statuses', () => {
    expect(ids(people.filter(isFormerStaff))).toEqual(['t', 'r', 'x']);
  });

  it('keeps suspended and notice-period staff as CURRENT — they still need managing', () => {
    expect(ids(filterRoster(people, 'current'))).toEqual(['a', 'p', 'l', 's', 'n']);
  });

  it('a record with no status is shown, never hidden', () => {
    expect(isFormerStaff({ employmentStatus: undefined })).toBe(false);
    expect(isFormerStaff({ employmentStatus: null })).toBe(false);
  });

  it('former and everyone views', () => {
    expect(ids(filterRoster(people, 'former'))).toEqual(['t', 'r', 'x']);
    expect(filterRoster(people, 'all')).toHaveLength(people.length);
  });

  it('counts both sides', () => {
    expect(countByStanding(people)).toEqual({ current: 5, former: 3 });
  });

  it('pickers drop leavers but keep one that is already the saved value', () => {
    expect(ids(currentStaffOptions(people))).toEqual(['a', 'p', 'l', 's', 'n']);
    expect(ids(currentStaffOptions(people, ['r', null, undefined]))).toEqual(['a', 'p', 'l', 's', 'n', 'r']);
  });

  it('recognises view names only', () => {
    expect(isRosterView('current')).toBe(true);
    expect(isRosterView('terminated')).toBe(false);
    expect(isRosterView(null)).toBe(false);
  });
});
