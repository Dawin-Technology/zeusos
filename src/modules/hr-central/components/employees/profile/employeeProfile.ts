/**
 * What the staff profile page works out from an employee record, with no
 * React and no Firestore: who may see which section, the head's facts, and a
 * sentence for each line of the record's history.
 *
 * Access here only decides what the page DRAWS. The rules and the HR
 * callables decide what a person may read or change.
 */
import type { RagTone } from '@/shared/components/data-display/RagBadge';
import { enumLabel } from '@/shared/utils/enumLabel';
import { isParentOrgPrincipal, isSuperUserEmail, type OrgKindUser } from '@/core/settings/org-kind';
import { departmentLabel } from '@/shared/constants/departments';
import { formatRecordDate, formatTenure, toRecordDate, type RecordDateLike } from '@/shared/components/record-shell';
import {
  EMPLOYMENT_STATUS_LABELS,
  isTerminalEmploymentStatus,
} from '../../../config/employee.constants';
import type { Employee, EmployeeAuditEntry } from '../../../types/employee.types';

export const EMPLOYMENT_STATUS_TONES: Record<string, RagTone> = {
  active: 'green',
  probation: 'amber',
  notice_period: 'amber',
  suspended: 'red',
  on_leave: 'blue',
  terminated: 'na',
  resigned: 'na',
  retired: 'na',
};

export const LEAVE_STATUS_TONES: Record<string, RagTone> = {
  draft: 'na',
  pending_approval: 'amber',
  pending_hr_review: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: 'na',
  withdrawn: 'na',
};

export interface EmployeeProfileAccess {
  /** Draw the standing actions (status, transfer, settlement, reinstate) and pay changes. */
  canManage: boolean;
  /** Draw the Payroll section. */
  canSeePay: boolean;
  /** Draw the History section (the record's audit trail). */
  canSeeHistory: boolean;
  /** Draw the System access section. */
  canSeeAccess: boolean;
}

export const NO_PROFILE_ACCESS: EmployeeProfileAccess = {
  canManage: false,
  canSeePay: false,
  canSeeHistory: false,
  canSeeAccess: false,
};

/**
 * Who the page can tell apart: an admin or owner, a super-user, and a
 * parent-org principal (HR is a parent-org service). Anyone else gets the
 * directory view of a colleague: no pay, no history, no access section.
 */
export function resolveProfileAccess(
  email: string | null | undefined,
  user: (OrgKindUser & { globalRole?: string }) | null | undefined,
): EmployeeProfileAccess {
  const admin = !!user && ['admin', 'owner'].includes(user.globalRole ?? '');
  const superUser = isSuperUserEmail(email);
  const parentOrg = !!user && isParentOrgPrincipal(email, user);
  const canManage = admin || superUser;
  return {
    canManage,
    canSeePay: canManage || parentOrg,
    canSeeHistory: canManage || parentOrg,
    canSeeAccess: canManage || parentOrg,
  };
}

export function employeeFullName(employee: Pick<Employee, 'firstName' | 'middleName' | 'lastName'> & { fullName?: string }): string {
  const joined = [employee.firstName, employee.middleName, employee.lastName].filter(Boolean).join(' ').trim();
  return joined || employee.fullName || 'Unnamed employee';
}

export function primaryPhoneOf(employee: Pick<Employee, 'phoneNumbers'>): string | undefined {
  const list = employee.phoneNumbers ?? [];
  return list.find((p) => p.isPrimary)?.number || list[0]?.number;
}

/** The day this person's service ended, when it has. */
export function exitDateOf(employee: Employee): Date | null {
  if (!isTerminalEmploymentStatus(employee.employmentStatus)) return null;
  const dates = employee.employmentDates as { exitDate?: RecordDateLike; lastWorkingDate?: RecordDateLike } | undefined;
  const fromDates = toRecordDate(dates?.lastWorkingDate ?? null) ?? toRecordDate(dates?.exitDate ?? null);
  if (fromDates) return fromDates;
  const periods = employee.employmentPeriods ?? [];
  const last = periods[periods.length - 1];
  return toRecordDate(last?.endDate ?? null) ?? toRecordDate(last?.exitDate ?? null);
}

export interface TenureFact {
  /** "2 years, 3 months", or null when the joining date is unknown. */
  value: string | null;
  hint: string;
}

/** Service to today, or to the day they left. Never guessed from a missing date. */
export function tenureOf(employee: Employee, now: Date = new Date()): TenureFact {
  const joined = toRecordDate(employee.employmentDates?.joiningDate ?? null);
  if (!joined) return { value: null, hint: 'No joining date on record' };
  const left = exitDateOf(employee);
  return {
    value: formatTenure(joined, left ?? now),
    hint: left
      ? `${formatRecordDate(joined)} to ${formatRecordDate(left)}`
      : `Since ${formatRecordDate(joined)}`,
  };
}

/** Fields whose before and after values are safe to print in the history. */
const PRINTABLE_FIELDS: Record<string, { label: string; show: (v: unknown) => string }> = {
  employmentStatus: { label: 'Status', show: (v) => enumLabel(String(v ?? ''), EMPLOYMENT_STATUS_LABELS) },
  'position.title': { label: 'Job title', show: (v) => String(v ?? '') },
  'position.departmentId': { label: 'Department', show: (v) => departmentLabel(String(v ?? '')) },
  'position.location': { label: 'Location', show: (v) => String(v ?? '') },
  subsidiaryId: { label: 'Company', show: (v) => String(v ?? '') },
};

const ACTION_VERBS: Record<EmployeeAuditEntry['action'], string> = {
  created: 'Record created',
  updated: 'Record updated',
  status_changed: 'Status changed',
  document_added: 'Document added',
  document_removed: 'Document removed',
  access_modified: 'System access changed',
};

function fieldLabel(field: string): string {
  const known = PRINTABLE_FIELDS[field]?.label;
  if (known) return known;
  const leaf = field.split('.').pop() ?? field;
  return leaf
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
}

export interface AuditLine {
  title: string;
  /** "Probation → Active" for the few fields whose values may be printed. */
  change: string | null;
}

/**
 * One line of history as a sentence. A value is printed only for the fields
 * in `PRINTABLE_FIELDS`: an audit entry can hold anything that was on the
 * record, pay included, and the history is not the place to show it.
 */
export function describeAuditEntry(entry: Pick<EmployeeAuditEntry, 'action' | 'field' | 'oldValue' | 'newValue'>): AuditLine {
  const verb = ACTION_VERBS[entry.action] ?? 'Record changed';
  const field = entry.field?.trim();
  if (!field) return { title: verb, change: null };
  const printable = PRINTABLE_FIELDS[field];
  const title = entry.action === 'status_changed' ? verb : `${fieldLabel(field)} changed`;
  if (!printable) return { title, change: null };
  const from = entry.oldValue === undefined || entry.oldValue === null || entry.oldValue === '' ? null : printable.show(entry.oldValue);
  const to = entry.newValue === undefined || entry.newValue === null || entry.newValue === '' ? null : printable.show(entry.newValue);
  if (!from && !to) return { title, change: null };
  return { title, change: `${from ?? 'Not set'} → ${to ?? 'Not set'}` };
}
