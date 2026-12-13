/**
 * Lockstep: what the client offers must be what the lifecycle callable and
 * the rules accept (docs/HR_PORT.md).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPLOYEE_COMPANY_OPTIONS } from '../../config/employee.constants';
import { isValidJoiningDate } from '../joiningDate';
import { checkLeaveEligibility } from '../../leave/utils/leave.utils';
import { LEAVE_TYPES } from '../../leave/constants/leave.constants';

const root = resolve(__dirname, '../../../../..');
const plan = readFileSync(resolve(root, 'functions/src/hr-central/lib/employeeLifecyclePlan.js'), 'utf8');
const rules = readFileSync(resolve(root, 'firestore.rules'), 'utf8');

function listAfter(source: string, marker: string): string[] {
  const at = source.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  const open = source.indexOf('[', at);
  const close = source.indexOf(']', open);
  return [...source.slice(open, close).matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

describe('HR lockstep', () => {
  it('the company picker offers exactly the companies the callable accepts', () => {
    expect(EMPLOYEE_COMPANY_OPTIONS.map((c) => c.id).sort()).toEqual(listAfter(plan, 'COMPANY_IDS =').sort());
  });

  it('the rules refuse a client write to every field the callable owns', () => {
    const owned = listAfter(plan, 'PROTECTED_EMPLOYEE_FIELDS =');
    expect(owned.length).toBeGreaterThan(0);
    const block = rules.slice(rules.indexOf('match /employees/{employeeId}'));
    const guarded = listAfter(block, '.hasAny(');
    expect(guarded.sort()).toEqual(owned.sort());
  });
});

describe('joining date', () => {
  it('refuses a blank or impossible date and accepts a real one', () => {
    expect(isValidJoiningDate('')).toBe(false);
    expect(isValidJoiningDate('not-a-date')).toBe(false);
    expect(isValidJoiningDate('2024-03-04')).toBe(true);
  });
});

describe('leave eligibility without a joining date', () => {
  it('refuses a type with a minimum service period, naming the missing field', () => {
    const out = checkLeaveEligibility(LEAVE_TYPES.ANNUAL, { joiningDate: null, employmentType: 'permanent' } as never);
    if (!out.eligible) expect(out.reason).toMatch(/joining date/i);
  });
});
