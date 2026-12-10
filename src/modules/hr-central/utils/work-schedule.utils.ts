/**
 * Work-schedule helpers: the overtime hourly-rate baseline and per-employee
 * working-day counts, both read from `employee.workSchedule`.
 *
 * Baseline hourly rate = basicSalary / (weeklyHours x 52 / 12): 173.33 hours a
 * month on the default Monday-to-Friday, 40-hour schedule. A schedule may mark
 * some work days as half days (`halfDays`); they count as 0.5.
 */

import type { WorkDay, WorkSchedule } from '../types/employee.types';

/** Average weeks per month (52 weeks / 12 months). */
export const WEEKS_PER_MONTH = 52 / 12;

/** Fallback when an employee has no schedule set. */
export const DEFAULT_WEEKLY_HOURS = 40;

const DEFAULT_WORK_DAYS: WorkDay[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

/** JS Date#getDay() index (0 = Sunday) for each named work day. */
const DAY_INDEX: Record<WorkDay, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

/** Loose shape so both full Employee docs and summaries can be passed. */
export type ScheduleLike = Partial<Pick<
  WorkSchedule,
  'weeklyHours' | 'workDays' | 'halfDays' | 'overtimeEligible'
>> | null | undefined;

export function getWeeklyHours(schedule: ScheduleLike): number {
  const hours = Number(schedule?.weeklyHours);
  return hours > 0 ? hours : DEFAULT_WEEKLY_HOURS;
}

/** Contracted working hours in an average month (weeklyHours × 52 ÷ 12). */
export function getMonthlyWorkingHours(schedule: ScheduleLike): number {
  return getWeeklyHours(schedule) * WEEKS_PER_MONTH;
}

/**
 * Baseline hourly rate for overtime. Returns 0 when no basic salary is
 * set — callers must treat 0 as "baseline missing" and refuse to record
 * overtime rather than invent a rate.
 */
export function getBaselineHourlyRate(basicSalary: number, schedule: ScheduleLike): number {
  if (!basicSalary || basicSalary <= 0) return 0;
  return Math.round(basicSalary / getMonthlyWorkingHours(schedule));
}

export function isOvertimeEligible(schedule: ScheduleLike): boolean {
  return schedule?.overtimeEligible === true;
}

function scheduledDayIndexes(schedule: ScheduleLike): number[] {
  const days = schedule?.workDays?.length ? schedule.workDays : DEFAULT_WORK_DAYS;
  return days.map(d => DAY_INDEX[d]).filter(i => i !== undefined);
}

/** Whether `weekday` (Date#getDay(), 0 = Sunday) is a scheduled work day. */
export function isScheduledWorkday(schedule: ScheduleLike, weekday: number): boolean {
  return scheduledDayIndexes(schedule).includes(weekday);
}

/**
 * Weight of a weekday for working-day counts: 1 full day, 0.5 for
 * scheduled half days, 0 for off days.
 */
export function getScheduledDayWeight(schedule: ScheduleLike, weekday: number): number {
  if (!isScheduledWorkday(schedule, weekday)) return 0;
  const halfIdx = (schedule?.halfDays || []).map(d => DAY_INDEX[d]);
  return halfIdx.includes(weekday) ? 0.5 : 1;
}

/** Weighted working days in a month (1-based `month`) for a schedule. */
export function getScheduledWorkingDaysInMonth(
  schedule: ScheduleLike,
  year: number,
  month: number,
): number {
  const totalDays = new Date(year, month, 0).getDate();
  let workingDays = 0;
  for (let day = 1; day <= totalDays; day++) {
    workingDays += getScheduledDayWeight(schedule, new Date(year, month - 1, day).getDay());
  }
  return workingDays;
}
