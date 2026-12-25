/**
 * Staff profile (`/hr/employees/:employeeId`).
 *
 * This file is the container: it reads the employee (live), their direct
 * reports, leave requests and the record's history, owns the lifecycle
 * dialogs, and hands everything to `EmployeeProfileView`, which draws it.
 *
 * Standing (status, transfer, settlement, reinstatement) goes through the
 * dialogs and their callable; nothing here writes those fields. The Payroll,
 * History and System access sections are drawn only for the people
 * `resolveProfileAccess` can tell are HR.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { ExternalLink, Loader2, Shield, UserPlus } from 'lucide-react';

import { db } from '@/shared/services/firebase/firestore';
import { pushToast } from '@/shared/components/feedback';
import { enumLabel } from '@/shared/utils/enumLabel';
import {
  RecordKv,
  RecordKvList,
  RecordLoading,
  RecordPanel,
  RecordUnavailable,
} from '@/shared/components/record-shell';
import { useAuth } from '@/integration/store';
import { useCurrentDawinUser, createUser, getUserByUid } from '@/core/settings';

import { useDirectReports, useEmployee } from '@/modules/hr-central/hooks/useEmployee';
import { useEmployeePay } from '@/modules/hr-central/hooks/useEmployeePay';
import { useLeaveRequests } from '@/modules/hr-central/leave/hooks/useLeave';
import { RoleAssignmentSection } from '@/modules/hr-central/components/employees';
import { SubsidiaryAllocationsCard } from '@/modules/hr-central/components/employees/SubsidiaryAllocationsCard';
import { WebsiteProfileCard } from '@/modules/hr-central/components/employees/WebsiteProfileCard';
import { EmployeeStatusDialog } from '@/modules/hr-central/components/employees/EmployeeStatusDialog';
import { EmployeeReinstateDialog } from '@/modules/hr-central/components/employees/EmployeeReinstateDialog';
import { FinalSettlementDialog } from '@/modules/hr-central/components/employees/FinalSettlementDialog';
import { EmployeeTransferDialog } from '@/modules/hr-central/components/employees/EmployeeTransferDialog';
import { EmployeeProfileView } from '@/modules/hr-central/components/employees/profile/EmployeeProfileView';
import {
  employeeFullName,
  primaryPhoneOf,
  resolveProfileAccess,
} from '@/modules/hr-central/components/employees/profile/employeeProfile';
import { employeeService } from '@/modules/hr-central/services/employee.service';
import { useAdvances } from '@/modules/hr-central/payroll/hooks/usePayrollRecords';
import type { RecoverableBalance } from '@/modules/hr-central/payroll/utils/finalSettlement';
import { PayeePaymentMethodsPanel } from '@/modules/hr-central/payroll/components/PayeePaymentMethodsPanel';
import { PayMovementPanel } from '@/modules/hr-central/payroll/components/PayMovementPanel';
import { SalaryRevisionPanel } from '@/modules/hr-central/payroll/components/SalaryRevisionPanel';
import type { Employee, EmployeeAuditEntry, EmploymentStatus } from '@/modules/hr-central/types/employee.types';

const BACK = { to: '/hr/employees', label: 'Employees' };

/** The record's history, newest first. Read once per visit, for HR only. */
function useEmployeeAudit(employeeId: string | null, enabled: boolean) {
  const [entries, setEntries] = useState<EmployeeAuditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!employeeId || !enabled) {
      setEntries([]);
      return;
    }
    let live = true;
    setLoading(true);
    setError(null);
    getDocs(query(collection(db, 'employees', employeeId, 'audit'), orderBy('changedAt', 'desc'), limit(40)))
      .then((snap) => {
        if (!live) return;
        setEntries(snap.docs.map((d) => ({ ...(d.data() as EmployeeAuditEntry), id: d.id })));
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : 'The read was refused.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [employeeId, enabled]);

  return { entries, loading, error };
}

/** Statutory and payment details: drawn inside the Payroll section only. */
function StatutoryPanels({ employee }: { employee: Employee }) {
  const bank = employee.bankAccounts?.[0];
  const momo = employee.mobileMoneyAccounts?.[0];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <RecordPanel title="Statutory" description="Uganda: NSSF, PAYE and local service tax.">
        <RecordKvList>
          <RecordKv k="NSSF number">{employee.nssf?.memberNumber}</RecordKv>
          <RecordKv k="NSSF">{employee.nssf ? (employee.nssf.isActive ? 'Contributing' : 'Not contributing') : null}</RecordKv>
          <RecordKv k="TIN">{employee.tax?.tinNumber}</RecordKv>
          <RecordKv k="Tax exempt">{employee.tax ? (employee.tax.taxExempt ? 'Yes' : 'No') : null}</RecordKv>
          <RecordKv k="Local service tax">
            {employee.localServiceTax
              ? employee.localServiceTax.isApplicable
                ? employee.localServiceTax.district || 'Applies'
                : 'Does not apply'
              : null}
          </RecordKv>
        </RecordKvList>
      </RecordPanel>
      <RecordPanel
        title="On the employee record"
        description="Older payment details kept on the record. The verified payment methods above are what payroll pays to."
        action={
          <Link to={`/hr/payroll?employee=${employee.id}`} className="text-muted-foreground hover:text-foreground">
            Payslips
          </Link>
        }
      >
        <RecordKvList>
          <RecordKv k="Preferred method">
            {employee.preferredPaymentMethod ? enumLabel(employee.preferredPaymentMethod, {}) : null}
          </RecordKv>
          <RecordKv k="Bank">{bank?.bankName}</RecordKv>
          <RecordKv k="Account">{bank?.accountNumber ? `ending ${String(bank.accountNumber).slice(-4)}` : null}</RecordKv>
          <RecordKv k="Mobile money">{momo?.provider ? String(momo.provider).toUpperCase() : null}</RecordKv>
        </RecordKvList>
      </RecordPanel>
    </div>
  );
}

/** Whether this person has a platform profile, and the way to make one. */
function UserAccountPanel({ employee }: { employee: Employee }) {
  const navigate = useNavigate();
  const uid = employee.systemAccess?.userId;
  const [hasProfile, setHasProfile] = useState<boolean | null>(uid ? null : false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!uid) {
      setHasProfile(false);
      return;
    }
    let live = true;
    setHasProfile(null);
    getUserByUid('default', uid)
      .then((doc) => live && setHasProfile(!!doc))
      .catch(() => live && setHasProfile(false));
    return () => {
      live = false;
    };
  }, [uid]);

  async function create() {
    setCreating(true);
    try {
      const userData: Record<string, unknown> = {
        uid: uid || '',
        email: employee.email,
        displayName: employeeFullName(employee),
        jobTitle: employee.position?.title,
        department: employee.position?.departmentId,
        globalRole: 'member',
        isActive: true,
        subsidiaryAccess: [],
      };
      if (employee.photoUrl) userData.photoUrl = employee.photoUrl;
      const phone = primaryPhoneOf(employee);
      if (phone) userData.phone = phone;
      const newUserId = await createUser('default', userData as never);
      pushToast('User account created. Set their access next.', { tone: 'success' });
      navigate(`/admin/users/${newUserId}`);
    } catch (err) {
      pushToast(`The account was not created: ${err instanceof Error ? err.message : 'try again.'}`, { tone: 'error' });
    } finally {
      setCreating(false);
    }
  }

  return (
    <RecordPanel
      title="Platform user account"
      description="This person's login and the modules they can open."
      testId="employee-user-account"
    >
      {hasProfile === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Checking the account…
        </p>
      ) : hasProfile && uid ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-sm">
            <Shield className="h-4 w-4" style={{ color: 'var(--rag-green)' }} /> Has a user account
          </span>
          <Link
            to={`/admin/users/${uid}`}
            className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs font-medium"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in User Management
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {uid
              ? 'They have a login but no platform profile. Create one to set their access.'
              : 'They have no platform account. Create one to give them a login and module access.'}
          </p>
          <button
            type="button"
            onClick={create}
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
            {creating ? 'Creating…' : 'Create user account'}
          </button>
        </div>
      )}
    </RecordPanel>
  );
}

export function EmployeeDetailPage() {
  const { employeeId } = useParams<{ employeeId: string }>();
  const { email: authEmail, userId: authUserId } = useAuth();
  const { dawinUser } = useCurrentDawinUser();
  const access = useMemo(() => resolveProfileAccess(authEmail, dawinUser), [authEmail, dawinUser]);

  const { employee, loading, error, refresh } = useEmployee(employeeId || null);
  // Pay is read from its own record; a reader without payroll access gets none.
  const pay = useEmployeePay(employee);
  const { reports } = useDirectReports(employee ? employee.id : null);
  const leaveFilter = useMemo(() => ({ employeeId: employeeId ?? '' }), [employeeId]);
  const leave = useLeaveRequests(employeeId ? 'all' : '', leaveFilter);
  const audit = useEmployeeAudit(employee ? employee.id : null, access.canSeeHistory);

  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [statusPreset, setStatusPreset] = useState<EmploymentStatus | undefined>(undefined);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const [reinstateDialogOpen, setReinstateDialogOpen] = useState(false);
  const [settlementDialogOpen, setSettlementDialogOpen] = useState(false);

  // Open advance balances feed the final-settlement preview: a fully
  // recovered advance is not a debt.
  const { advances } = useAdvances(employeeId ? { employeeId } : undefined);
  const outstandingBalances: RecoverableBalance[] = (advances || [])
    .filter((a) => (a.status === 'disbursed' || a.status === 'partially_recovered') && Number(a.balanceRemaining) > 0)
    .map((a) => ({
      id: a.id,
      type: 'advance' as const,
      description: `Salary advance (${a.reason || 'no reason recorded'})`,
      balanceRemaining: Number(a.balanceRemaining) || 0,
      instalment: Number(a.monthlyDeduction) || 0,
    }));

  const openStatusDialog = (preset?: EmploymentStatus) => {
    setStatusPreset(preset);
    setStatusDialogOpen(true);
  };

  if (loading) return <RecordLoading label="Loading employee" />;
  if (error) {
    return <RecordUnavailable kind="error" noun="employee" detail={error.message} back={BACK} onRetry={refresh} />;
  }
  if (!employee) return <RecordUnavailable kind="missing" noun="employee" back={BACK} />;

  const fullName = employeeFullName(employee);
  const actor = authUserId || 'system';
  // The record is live, so a saved card shows its new values without a reload.
  const saved = (what: string) => () => pushToast(`${what} saved`, { tone: 'success' });

  return (
    <>
      <EmployeeProfileView
        employee={employee}
        access={access}
        directReports={reports}
        leaveRequests={leave.requests}
        leaveLoading={leave.isLoading}
        leaveError={leave.error}
        audit={audit.entries}
        auditLoading={audit.loading}
        auditError={audit.error}
        onConfirm={() => openStatusDialog('active')}
        onChangeStatus={() => openStatusDialog()}
        onTransfer={() => setTransferDialogOpen(true)}
        onEndEmployment={() => openStatusDialog('terminated')}
        onFinalSettlement={() => setSettlementDialogOpen(true)}
        onReinstate={() => setReinstateDialogOpen(true)}
        allocationsSlot={
          access.canSeeHistory ? (
            <>
              <SubsidiaryAllocationsCard employee={employee} onSaved={saved('Company split')} />
              <WebsiteProfileCard employee={employee} onSaved={saved('Website profile')} />
            </>
          ) : undefined
        }
        payrollSlot={
          access.canSeePay ? (
            <>
              {access.canManage && (
                <SalaryRevisionPanel
                  employeeId={employee.id}
                  employeeName={fullName}
                  currentBasicSalary={pay?.basicSalary ?? 0}
                  currentUserId={actor}
                />
              )}
              <PayMovementPanel employeeId={employee.id} />
              <PayeePaymentMethodsPanel employeeId={employee.id} currentUserId={authUserId} canManage={access.canManage} />
              <StatutoryPanels employee={employee} />
            </>
          ) : undefined
        }
        accessSlot={
          access.canSeeAccess ? (
            <>
              <RecordPanel
                title="Role assignment"
                description="The role profiles that route tasks and approvals to this person."
              >
                <RoleAssignmentSection
                  employee={employee}
                  onUpdate={async (empId, accessRoles) => {
                    await employeeService.updateEmployeeRoles(empId, accessRoles, actor);
                  }}
                  isEditable
                />
              </RecordPanel>
              {access.canManage && <UserAccountPanel employee={employee} />}
            </>
          ) : undefined
        }
      />

      {statusDialogOpen && (
        <EmployeeStatusDialog
          open={statusDialogOpen}
          employee={{
            id: employee.id,
            employeeNumber: employee.employeeNumber,
            fullName,
            employmentStatus: employee.employmentStatus,
          }}
          currentUserId={actor}
          presetStatus={statusPreset}
          onClose={() => setStatusDialogOpen(false)}
        />
      )}

      {settlementDialogOpen && (
        <FinalSettlementDialog
          open={settlementDialogOpen}
          employee={employee}
          outstanding={outstandingBalances}
          currentUserId={actor}
          onClose={() => setSettlementDialogOpen(false)}
        />
      )}

      {reinstateDialogOpen && (
        <EmployeeReinstateDialog
          open={reinstateDialogOpen}
          employee={employee}
          currentUserId={actor}
          onClose={() => setReinstateDialogOpen(false)}
        />
      )}

      {transferDialogOpen && (
        <EmployeeTransferDialog
          open={transferDialogOpen}
          employee={{
            id: employee.id,
            employeeNumber: employee.employeeNumber,
            fullName,
            currentTitle: employee.position?.title,
            currentDepartmentId: employee.position?.departmentId,
            currentBasicSalary: pay?.basicSalary ?? 0,
          }}
          currentUserId={actor}
          onClose={() => setTransferDialogOpen(false)}
        />
      )}
    </>
  );
}

export default EmployeeDetailPage;
