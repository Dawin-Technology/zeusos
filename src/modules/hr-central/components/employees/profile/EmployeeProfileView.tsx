/**
 * A staff profile, drawn from the employee record and the lists the page
 * hands in. No Firestore here.
 *
 * Head: who they are, their standing, where they sit, how to reach them, and
 * the actions this viewer may take. Facts: service, leave, reporting line.
 * Tabs live in the URL (`?tab=`). The rail keeps contact, reporting and the
 * key facts in view on every tab.
 *
 * What is drawn follows `access`: a colleague sees the directory view; pay,
 * history and system access are drawn only for the people the page can tell
 * are HR. Standing is changed by the page's dialogs, which call the lifecycle
 * callable; nothing here writes to the record.
 */
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  Briefcase,
  CalendarDays,
  ChevronDown,
  GraduationCap,
  History,
  LogOut,
  Mail,
  Pencil,
  Phone,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Undo2,
  User,
  UserMinus,
  Wallet,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/core/components/ui/dropdown-menu';
import { EnumChip } from '@/shared/components/data-display/EnumChip';
import { EmptyState } from '@/shared/components/data-display/EmptyState';
import { PersonName } from '@/shared/people';
import { enumLabel } from '@/shared/utils/enumLabel';
import { departmentLabel } from '@/shared/constants/departments';
import { WriteMemoButton } from '@/modules/memos/components/WriteMemoButton';
import {
  RecordColumns,
  RecordFacts,
  RecordHeader,
  RecordKv,
  RecordKvList,
  RecordPage,
  RecordPanel,
  RecordTabPanel,
  RecordTabs,
  formatRecordDate,
  formatRecordDateTime,
  useRecordTab,
  type RecordFact,
  type RecordTab,
} from '@/shared/components/record-shell';
import {
  EMPLOYMENT_STATUS_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  GENDER_LABELS,
  MARITAL_STATUS_LABELS,
  employeeCompanyLabel,
  isTerminalEmploymentStatus,
} from '../../../config/employee.constants';
import { LEAVE_STATUS_LABELS, LEAVE_TYPE_LABELS } from '../../../leave/constants/leave.constants';
import type { LeaveRequest } from '../../../leave/types/leave.types';
import type { Employee, EmployeeAuditEntry, EmployeeSummary } from '../../../types/employee.types';
import {
  EMPLOYMENT_STATUS_TONES,
  LEAVE_STATUS_TONES,
  describeAuditEntry,
  employeeFullName,
  exitDateOf,
  primaryPhoneOf,
  tenureOf,
  type EmployeeProfileAccess,
} from './employeeProfile';

export type EmployeeProfileTabId = 'overview' | 'employment' | 'leave' | 'payroll' | 'skills' | 'history' | 'access';

export interface EmployeeProfileViewProps {
  employee: Employee;
  access: EmployeeProfileAccess;
  directReports?: EmployeeSummary[];
  leaveRequests?: LeaveRequest[];
  leaveLoading?: boolean;
  leaveError?: string | null;
  audit?: EmployeeAuditEntry[];
  auditLoading?: boolean;
  auditError?: string | null;
  /** Standing actions: each opens one of the page's dialogs. */
  onConfirm: () => void;
  onChangeStatus: () => void;
  onTransfer: () => void;
  onEndEmployment: () => void;
  onFinalSettlement: () => void;
  onReinstate: () => void;
  /** Sections that read or write for themselves; the page supplies them. */
  allocationsSlot?: ReactNode;
  payrollSlot?: ReactNode;
  accessSlot?: ReactNode;
  now?: Date;
}

const btn = 'inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs font-medium disabled:opacity-60';
const btnPrimary =
  'inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60';

function companyLabel(subsidiaryId: string | undefined): string | null {
  return subsidiaryId ? employeeCompanyLabel(subsidiaryId) : null;
}

function days(n: number | undefined): string {
  const v = Number(n) || 0;
  return `${v} day${v === 1 ? '' : 's'}`;
}

function ListError({ what, detail }: { what: string; detail: string }) {
  return (
    <p className="rounded-md border px-3 py-2 text-sm text-destructive" role="alert">
      {what} could not be loaded: {detail}
    </p>
  );
}

export function EmployeeProfileView({
  employee,
  access,
  directReports = [],
  leaveRequests = [],
  leaveLoading,
  leaveError,
  audit = [],
  auditLoading,
  auditError,
  onConfirm,
  onChangeStatus,
  onTransfer,
  onEndEmployment,
  onFinalSettlement,
  onReinstate,
  allocationsSlot,
  payrollSlot,
  accessSlot,
  now,
}: EmployeeProfileViewProps) {
  const fullName = employeeFullName(employee);
  const hasLeft = isTerminalEmploymentStatus(employee.employmentStatus);
  const leftOn = exitDateOf(employee);
  const tenure = tenureOf(employee, now);
  const phone = primaryPhoneOf(employee);
  const company = companyLabel(employee.subsidiaryId);
  const department = employee.position?.departmentId ? departmentLabel(employee.position.departmentId) : null;
  const location = employee.position?.location || employee.addresses?.[0]?.city;
  const managerId = employee.position?.reportingTo;
  const reportCount = directReports.length || Number(employee.position?.directReports) || 0;
  const periods = employee.employmentPeriods ?? [];
  const emergency = employee.emergencyContacts?.[0];

  const tabs = useMemo<RecordTab<EmployeeProfileTabId>[]>(() => {
    const list: RecordTab<EmployeeProfileTabId>[] = [
      { id: 'overview', label: 'Overview', icon: User },
      { id: 'employment', label: 'Employment', icon: Briefcase },
      { id: 'leave', label: 'Leave', icon: CalendarDays, count: leaveRequests.length || undefined },
    ];
    if (access.canSeePay && payrollSlot) list.push({ id: 'payroll', label: 'Payroll', icon: Wallet });
    list.push({ id: 'skills', label: 'Skills', icon: GraduationCap });
    if (access.canSeeHistory) list.push({ id: 'history', label: 'History', icon: History });
    if (access.canSeeAccess && accessSlot) list.push({ id: 'access', label: 'System access', icon: ShieldCheck });
    return list;
  }, [access, payrollSlot, accessSlot, leaveRequests.length]);
  const [tab, setTab] = useRecordTab(tabs);

  const sortedLeave = useMemo(
    () =>
      [...leaveRequests].sort(
        (a, b) => (b.startDate?.toMillis?.() ?? 0) - (a.startDate?.toMillis?.() ?? 0),
      ),
    [leaveRequests],
  );

  const facts: RecordFact[] = [
    { label: hasLeft ? 'Service' : 'Tenure', value: tenure.value ?? '—', hint: tenure.hint },
    hasLeft
      ? { label: 'Left', value: leftOn ? formatRecordDate(leftOn) : '—', hint: enumLabel(employee.employmentStatus, EMPLOYMENT_STATUS_LABELS) }
      : {
          label: 'Annual leave left',
          value: days(employee.leaveBalance?.annual),
          hint: employee.leaveBalance?.carriedOver ? `${days(employee.leaveBalance.carriedOver)} carried over` : undefined,
        },
    {
      label: 'Reports to',
      value: managerId ? <PersonName id={managerId} fallback="Not on the roster" /> : '—',
      hint: managerId ? undefined : 'No manager recorded',
    },
    { label: 'Direct reports', value: String(reportCount) },
    { label: 'Employment', value: enumLabel(employee.employmentType, EMPLOYMENT_TYPE_LABELS) },
  ];

  return (
    <RecordPage className="p-0 sm:p-0">
      <RecordHeader
        back={{ to: '/hr/employees', label: 'Employees' }}
        title={fullName}
        titleTestId="employee-name"
        photoUrl={employee.photoUrl}
        badges={<EnumChip value={employee.employmentStatus} labels={EMPLOYMENT_STATUS_LABELS} tones={EMPLOYMENT_STATUS_TONES} />}
        meta={[employee.position?.title, department, company, employee.employeeNumber ? `No. ${employee.employeeNumber}` : null]}
        actions={
          <>
            {employee.email && (
              <a href={`mailto:${employee.email}`} className={btn} data-testid="employee-email">
                <Mail className="h-3.5 w-3.5" /> Email
              </a>
            )}
            {phone && (
              <a href={`tel:${phone.replace(/\s+/g, '')}`} className={btn} data-testid="employee-call">
                <Phone className="h-3.5 w-3.5" /> Call
              </a>
            )}
            {!hasLeft && access.canSeeHistory && (
              <Link to={`/hr/leave/new?employee=${employee.id}`} className={btn} data-testid="employee-request-leave">
                <CalendarDays className="h-3.5 w-3.5" /> Request leave
              </Link>
            )}
            {access.canManage && employee.employmentStatus === 'probation' && (
              <button type="button" className={btnPrimary} onClick={onConfirm} data-testid="employee-confirm">
                <BadgeCheck className="h-3.5 w-3.5" /> Confirm to permanent
              </button>
            )}
            {access.canSeeHistory && (
              <Link to={`/hr/employees/${employee.id}/edit`} className={btn} data-testid="employee-edit">
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Link>
            )}
            <WriteMemoButton type="employee" id={employee.id} label={fullName} />
            {access.canManage && !hasLeft && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className={btn} data-testid="employee-standing-menu">
                    Standing <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={onChangeStatus}>
                    <RefreshCw className="mr-2 h-4 w-4" /> Change status
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onTransfer}>
                    <TrendingUp className="mr-2 h-4 w-4" /> Promote or transfer
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onEndEmployment}>
                    <LogOut className="mr-2 h-4 w-4" /> End employment
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />

      {hasLeft && (
        <div
          className="flex flex-col gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
          style={{ backgroundColor: 'var(--bg-sunken)' }}
          data-testid="employee-left-banner"
        >
          <span className="flex items-start gap-2">
            <UserMinus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              <b>No longer on staff.</b> {enumLabel(employee.employmentStatus, EMPLOYMENT_STATUS_LABELS)}
              {leftOn ? ` on ${formatRecordDate(leftOn)}` : ''}
              {employee.terminationReason ? ` (${enumLabel(String(employee.terminationReason), {}).toLowerCase()})` : ''}. The record is kept
              for payroll and service history.
            </span>
          </span>
          {access.canManage && (
            <span className="flex shrink-0 flex-wrap gap-2">
              <button type="button" className={btn} onClick={onFinalSettlement} data-testid="employee-settlement">
                <Wallet className="h-3.5 w-3.5" /> Final settlement
              </button>
              <button type="button" className={btn} onClick={onReinstate} data-testid="employee-reinstate">
                <Undo2 className="h-3.5 w-3.5" /> Reinstate
              </button>
            </span>
          )}
        </div>
      )}

      <RecordFacts facts={facts} />

      <RecordColumns
        main={
          <>
            <RecordTabs tabs={tabs} current={tab} onChange={setTab} label="Profile sections" idPrefix="employee" />

            <RecordTabPanel id="overview" current={tab} idPrefix="employee" className="space-y-4">
              <RecordPanel title="Role">
                <RecordKvList>
                  <RecordKv k="Job title">{employee.position?.title}</RecordKv>
                  <RecordKv k="Department">{department}</RecordKv>
                  <RecordKv k="Company">{company}</RecordKv>
                  <RecordKv k="Location">{location}</RecordKv>
                  <RecordKv k="Joined">{formatRecordDate(employee.employmentDates?.joiningDate ?? null, '')}</RecordKv>
                </RecordKvList>
              </RecordPanel>

              {access.canSeeHistory && (
                <RecordPanel title="Personal" description="Held by HR. Not part of the staff directory.">
                  <RecordKvList>
                    <RecordKv k="Date of birth">{formatRecordDate(employee.dateOfBirth ?? null, '')}</RecordKv>
                    <RecordKv k="Gender">{employee.gender ? enumLabel(employee.gender, GENDER_LABELS) : null}</RecordKv>
                    <RecordKv k="Nationality">{employee.nationality}</RecordKv>
                    <RecordKv k="Marital status">
                      {employee.maritalStatus ? enumLabel(employee.maritalStatus, MARITAL_STATUS_LABELS) : null}
                    </RecordKv>
                    <RecordKv k="Personal email">{employee.personalEmail}</RecordKv>
                  </RecordKvList>
                </RecordPanel>
              )}

              {access.canSeeHistory && (
                <RecordPanel title="Emergency contact" testId="employee-emergency">
                  {emergency ? (
                    <RecordKvList>
                      <RecordKv k="Name">{emergency.name}</RecordKv>
                      <RecordKv k="Relationship">{emergency.relationship}</RecordKv>
                      <RecordKv k="Phone">{emergency.phoneNumbers?.[0]?.number}</RecordKv>
                    </RecordKvList>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      None on record.{' '}
                      <Link to={`/hr/employees/${employee.id}/edit`} className="underline">
                        Add one
                      </Link>
                    </p>
                  )}
                </RecordPanel>
              )}

              {allocationsSlot}
            </RecordTabPanel>

            <RecordTabPanel id="employment" current={tab} idPrefix="employee" className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <RecordPanel title="Position">
                  <RecordKvList>
                    <RecordKv k="Job title">{employee.position?.title}</RecordKv>
                    <RecordKv k="Job code">{employee.position?.jobCode}</RecordKv>
                    <RecordKv k="Grade">{employee.position?.gradeLevel}</RecordKv>
                    <RecordKv k="Department">{department}</RecordKv>
                    <RecordKv k="Location">{employee.position?.location}</RecordKv>
                    <RecordKv k="Manages people">{employee.position?.isManagement ? 'Yes' : 'No'}</RecordKv>
                  </RecordKvList>
                </RecordPanel>
                <RecordPanel title="Dates">
                  <RecordKvList>
                    <RecordKv k="Joined">{formatRecordDate(employee.employmentDates?.joiningDate ?? null, '')}</RecordKv>
                    <RecordKv k="Probation">
                      {employee.employmentDates?.probationEndDate
                        ? `to ${formatRecordDate(employee.employmentDates.probationEndDate)}`
                        : null}
                    </RecordKv>
                    <RecordKv k="Confirmed">{formatRecordDate(employee.employmentDates?.confirmationDate ?? null, '')}</RecordKv>
                    <RecordKv k="Last promoted">{formatRecordDate(employee.employmentDates?.lastPromotionDate ?? null, '')}</RecordKv>
                    <RecordKv k="Employment">{enumLabel(employee.employmentType, EMPLOYMENT_TYPE_LABELS)}</RecordKv>
                    <RecordKv k="Status">{enumLabel(employee.employmentStatus, EMPLOYMENT_STATUS_LABELS)}</RecordKv>
                  </RecordKvList>
                </RecordPanel>
              </div>

              {(periods.length > 1 || (hasLeft && periods.length > 0)) && (
                <RecordPanel
                  title="Service history"
                  description="Each period is paid on its own dates. Payslips from an earlier period keep their original proration."
                  testId="employee-service-history"
                >
                  <ol className="space-y-2">
                    {periods.map((period, index) => {
                      const end = period.endDate ?? period.exitDate;
                      return (
                        <li key={period.id ?? index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                          <div>
                            <p className="text-sm font-medium">
                              {formatRecordDate(period.startDate)} to {end ? formatRecordDate(end) : 'present'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Period {index + 1}
                              {period.endStatus ? ` · ended: ${enumLabel(period.endStatus, EMPLOYMENT_STATUS_LABELS)}` : ''}
                              {period.endReason ? ` (${enumLabel(String(period.endReason), {}).toLowerCase()})` : ''}
                            </p>
                          </div>
                          {period.reinstatement && (
                            <span className="rounded-full border px-2 py-0.5 text-xs">
                              Reinstated ·{' '}
                              {period.reinstatement.serviceContinuity === 'continuous' ? 'continuous service' : 'break in service'}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </RecordPanel>
              )}

              <RecordPanel title="Work schedule">
                <RecordKvList>
                  <RecordKv k="Pattern">{employee.workSchedule?.type ? enumLabel(employee.workSchedule.type, {}) : null}</RecordKv>
                  <RecordKv k="Hours">
                    {employee.workSchedule?.startTime && employee.workSchedule?.endTime
                      ? `${employee.workSchedule.startTime} to ${employee.workSchedule.endTime}`
                      : null}
                  </RecordKv>
                  <RecordKv k="Weekly hours">
                    {employee.workSchedule?.weeklyHours ? `${employee.workSchedule.weeklyHours} hours` : null}
                  </RecordKv>
                  <RecordKv k="Can work remotely">
                    {employee.workSchedule ? (employee.workSchedule.isRemoteEligible ? 'Yes' : 'No') : null}
                  </RecordKv>
                </RecordKvList>
              </RecordPanel>
            </RecordTabPanel>

            <RecordTabPanel id="leave" current={tab} idPrefix="employee" className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="employee-leave-balances">
                {[
                  { label: 'Annual', value: employee.leaveBalance?.annual },
                  { label: 'Sick', value: employee.leaveBalance?.sick },
                  { label: 'Compassionate', value: employee.leaveBalance?.compassionate },
                  { label: 'Carried over', value: employee.leaveBalance?.carriedOver },
                ].map((b) => (
                  <div key={b.label} className="rounded-xl border bg-card px-4 py-3">
                    <p className="text-xs text-muted-foreground">{b.label}</p>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums">{days(b.value)}</p>
                  </div>
                ))}
              </div>

              <RecordPanel
                title="Requests"
                action={
                  access.canSeeHistory ? (
                    <Link to={`/hr/leave?employee=${employee.id}`} className="text-muted-foreground hover:text-foreground">
                      Open in Leave
                    </Link>
                  ) : undefined
                }
                testId="employee-leave-requests"
              >
                {leaveError ? (
                  <ListError what="Leave requests" detail={leaveError} />
                ) : leaveLoading ? (
                  <p className="text-sm text-muted-foreground">Loading requests…</p>
                ) : sortedLeave.length === 0 ? (
                  <EmptyState
                    size="compact"
                    icon={<CalendarDays className="h-5 w-5" />}
                    title="No leave requests"
                    message={hasLeft ? 'None were made during their service.' : 'Requests appear here once one is made.'}
                  />
                ) : (
                  <ul className="divide-y">
                    {sortedLeave.slice(0, 8).map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            {enumLabel(r.leaveType, LEAVE_TYPE_LABELS)} · {days(r.totalWorkingDays)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatRecordDate(r.startDate)} to {formatRecordDate(r.endDate)}
                            {r.requestNumber ? ` · ${r.requestNumber}` : ''}
                          </p>
                        </div>
                        <EnumChip value={r.status} labels={LEAVE_STATUS_LABELS} tones={LEAVE_STATUS_TONES} />
                      </li>
                    ))}
                  </ul>
                )}
                {sortedLeave.length > 8 && (
                  <p className="mt-2 text-xs text-muted-foreground">Showing the latest 8 of {sortedLeave.length}.</p>
                )}
              </RecordPanel>

              <RecordPanel title="Yearly entitlement">
                <RecordKvList>
                  <RecordKv k="Annual">{employee.leaveEntitlements ? days(employee.leaveEntitlements.annualLeave) : null}</RecordKv>
                  <RecordKv k="Sick">{employee.leaveEntitlements ? days(employee.leaveEntitlements.sickLeave) : null}</RecordKv>
                  <RecordKv k="Maternity">{employee.leaveEntitlements ? days(employee.leaveEntitlements.maternityLeave) : null}</RecordKv>
                  <RecordKv k="Paternity">{employee.leaveEntitlements ? days(employee.leaveEntitlements.paternityLeave) : null}</RecordKv>
                  <RecordKv k="Study">{employee.leaveEntitlements ? days(employee.leaveEntitlements.studyLeave) : null}</RecordKv>
                </RecordKvList>
              </RecordPanel>
            </RecordTabPanel>

            {access.canSeePay && payrollSlot && (
              <RecordTabPanel id="payroll" current={tab} idPrefix="employee" className="space-y-4">
                {payrollSlot}
              </RecordTabPanel>
            )}

            <RecordTabPanel id="skills" current={tab} idPrefix="employee" className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <RecordPanel title="Skills">
                  {employee.skills?.length ? (
                    <ul className="divide-y">
                      {employee.skills.map((skill, i) => (
                        <li key={skill.id ?? i} className="flex items-center justify-between gap-3 py-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{skill.name}</p>
                            <p className="text-xs text-muted-foreground">{enumLabel(skill.category, {})}</p>
                          </div>
                          <span className="rounded-full border px-2 py-0.5 text-xs">{enumLabel(skill.proficiencyLevel, {})}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No skills recorded.</p>
                  )}
                </RecordPanel>
                <RecordPanel title="Certifications">
                  {employee.certifications?.length ? (
                    <ul className="divide-y">
                      {employee.certifications.map((cert, i) => (
                        <li key={cert.id ?? i} className="py-2">
                          <p className="text-sm font-medium">{cert.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {cert.issuingBody} · issued {formatRecordDate(cert.issueDate)}
                            {cert.expiryDate ? ` · expires ${formatRecordDate(cert.expiryDate)}` : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No certifications recorded.</p>
                  )}
                </RecordPanel>
                <RecordPanel title="Education">
                  {employee.education?.length ? (
                    <ul className="divide-y">
                      {employee.education.map((edu, i) => (
                        <li key={edu.id ?? i} className="py-2">
                          <p className="text-sm font-medium">{edu.qualification}</p>
                          <p className="text-xs text-muted-foreground">
                            {[edu.institution, edu.fieldOfStudy].filter(Boolean).join(' · ')}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No education recorded.</p>
                  )}
                </RecordPanel>
                <RecordPanel title="Earlier work">
                  {employee.workExperience?.length ? (
                    <ul className="divide-y">
                      {employee.workExperience.map((exp, i) => (
                        <li key={exp.id ?? i} className="py-2">
                          <p className="text-sm font-medium">{exp.position}</p>
                          <p className="text-xs text-muted-foreground">
                            {exp.company} · {formatRecordDate(exp.startDate)} to{' '}
                            {exp.isCurrent ? 'present' : formatRecordDate(exp.endDate ?? null)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No earlier work recorded.</p>
                  )}
                </RecordPanel>
              </div>
            </RecordTabPanel>

            {access.canSeeHistory && (
              <RecordTabPanel id="history" current={tab} idPrefix="employee" className="space-y-4">
                <RecordPanel
                  title="Record history"
                  description="Who changed this record and when. Values are shown for standing and position only."
                  testId="employee-history"
                >
                  {auditError ? (
                    <ListError what="The history" detail={auditError} />
                  ) : auditLoading ? (
                    <p className="text-sm text-muted-foreground">Loading history…</p>
                  ) : audit.length === 0 ? (
                    <EmptyState size="compact" icon={<History className="h-5 w-5" />} title="No changes recorded yet" />
                  ) : (
                    <ol className="divide-y">
                      {audit.map((entry) => {
                        const line = describeAuditEntry(entry);
                        return (
                          <li key={entry.id} className="py-2.5">
                            <p className="text-sm font-medium">{line.title}</p>
                            {line.change && <p className="text-sm">{line.change}</p>}
                            {entry.reason && <p className="text-xs text-muted-foreground">Reason: {entry.reason}</p>}
                            <div className="text-xs text-muted-foreground">
                              <PersonName id={entry.changedBy} fallback="Someone" /> · {formatRecordDateTime(entry.changedAt)}
                              {entry.effectiveDate ? ` · effective ${formatRecordDate(entry.effectiveDate)}` : ''}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </RecordPanel>
              </RecordTabPanel>
            )}

            {access.canSeeAccess && accessSlot && (
              <RecordTabPanel id="access" current={tab} idPrefix="employee" className="space-y-4">
                {accessSlot}
              </RecordTabPanel>
            )}
          </>
        }
        rail={
          <>
            <RecordPanel title="Contact" testId="employee-contact">
              <RecordKvList>
                <RecordKv k="Work email">
                  {employee.email ? (
                    <a href={`mailto:${employee.email}`} className="underline">
                      {employee.email}
                    </a>
                  ) : null}
                </RecordKv>
                <RecordKv k="Phone">
                  {phone ? (
                    <a href={`tel:${phone.replace(/\s+/g, '')}`} className="underline">
                      {phone}
                    </a>
                  ) : null}
                </RecordKv>
                <RecordKv k="Location">{location}</RecordKv>
              </RecordKvList>
            </RecordPanel>

            <RecordPanel title="Reporting line" testId="employee-reporting">
              <RecordKvList>
                <RecordKv k="Reports to">
                  {managerId ? (
                    <Link to={`/hr/employees/${managerId}`} className="underline">
                      <PersonName id={managerId} fallback="Not on the roster" />
                    </Link>
                  ) : null}
                </RecordKv>
              </RecordKvList>
              <div className="mt-2 border-t pt-2">
                <p className="text-xs font-medium text-muted-foreground">Direct reports ({reportCount})</p>
                {directReports.length > 0 ? (
                  <ul className="mt-1 space-y-1">
                    {directReports.slice(0, 8).map((r) => (
                      <li key={r.id} className="text-sm">
                        <Link to={`/hr/employees/${r.id}`} className="underline">
                          {r.fullName}
                        </Link>
                        {r.title ? <span className="text-muted-foreground"> · {r.title}</span> : null}
                      </li>
                    ))}
                    {directReports.length > 8 && (
                      <li className="text-xs text-muted-foreground">and {directReports.length - 8} more</li>
                    )}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">{reportCount > 0 ? 'Names not loaded.' : 'Nobody reports to them.'}</p>
                )}
              </div>
            </RecordPanel>

            <RecordPanel title="Key facts">
              <RecordKvList>
                <RecordKv k="Employee no.">{employee.employeeNumber}</RecordKv>
                <RecordKv k="Company">{company}</RecordKv>
                <RecordKv k="Department">{department}</RecordKv>
                <RecordKv k="Joined">{formatRecordDate(employee.employmentDates?.joiningDate ?? null, '')}</RecordKv>
                <RecordKv k="Login">{employee.systemAccess?.userId ? 'Has a login' : 'No login'}</RecordKv>
              </RecordKvList>
            </RecordPanel>
          </>
        }
      />
    </RecordPage>
  );
}

export default EmployeeProfileView;
