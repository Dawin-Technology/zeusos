/**
 * The ONE month a one-time deduction applies in.
 *
 * `effectivePeriod` is the field the calculator was written against, but
 * the deductions form also carries `startMonth` for every schedule, and
 * the August 2026 late penalties were saved with ONLY that: seven
 * records that no payroll run ever picked up, with no error. Read the
 * month through this helper everywhere so either spelling applies.
 */
export function oneTimeDeductionPeriod(record: {
  effectivePeriod?: string | null;
  startMonth?: string | null;
}): string | undefined {
  const period = record.effectivePeriod || record.startMonth || undefined;
  return period && /^\d{4}-\d{2}$/.test(period) ? period : undefined;
}
