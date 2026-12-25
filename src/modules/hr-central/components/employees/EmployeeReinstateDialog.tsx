/**
 * EmployeeReinstateDialog.tsx
 *
 * Brings a terminated / resigned / retired employee back onto the
 * payroll, on the SAME employee record — same employee number, same
 * payslip history, same year-to-date figures. Creating a second record
 * for a returner is the thing this dialog exists to prevent.
 *
 * Three answers it will not default for you:
 *   - the return date, because it decides which month starts prorating;
 *   - whether prior service counts, because it decides tenure, leave
 *     accrual and notice entitlement;
 *   - whether the login comes back, because access is not payroll.
 *
 * The stint that ended is preserved as service history, so the months
 * already worked and paid keep prorating exactly as they did.
 */

import { useMemo, useState } from 'react';
import { Loader2, AlertCircle, History } from 'lucide-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { Button } from '@/core/components/ui/button';
import { Label } from '@/core/components/ui/label';
import { Input } from '@/core/components/ui/input';
import { Textarea } from '@/core/components/ui/textarea';
import { Checkbox } from '@/core/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/core/components/ui/select';
import { Alert, AlertDescription } from '@/core/components/ui/alert';

import type {
  Employee,
  EmploymentStatus,
  ServiceContinuity,
} from '../../types/employee.types';
import { EMPLOYMENT_STATUS_LABELS } from '../../config/employee.constants';
import { useEmployeePay } from '../../hooks/useEmployeePay';
import { validateReinstatement } from '../../utils/reinstatement';
import { toDateOrNull } from '../../payroll/utils/firestoreDate';
import { useEmployeeActions } from '../../hooks/useEmployee';
import { formatMoney } from '@/shared/utils/money';
import { FUNCTIONAL_CURRENCY } from '@/shared/constants/functionalCurrency';
import { describeCallableError } from '@/shared/utils/callableError';

interface EmployeeReinstateDialogProps {
  open: boolean;
  employee: Employee;
  /** Firebase Auth uid of the acting user (recorded on the audit trail). */
  currentUserId: string;
  onClose: () => void;
  onSuccess?: () => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value: unknown): string {
  const date = toDateOrNull(value as Parameters<typeof toDateOrNull>[0]);
  return date ? date.toISOString().slice(0, 10) : '—';
}

export function EmployeeReinstateDialog({
  open,
  employee,
  currentUserId,
  onClose,
  onSuccess,
}: EmployeeReinstateDialogProps) {
  const { reinstate, loading, error } = useEmployeeActions(currentUserId || 'system');

  const [reinstatementDate, setReinstatementDate] = useState<string>(todayIso());
  const currentPay = useEmployeePay(employee);
  const [newStatus, setNewStatus] = useState<Extract<EmploymentStatus, 'active' | 'probation'>>('active');
  const [serviceContinuity, setServiceContinuity] = useState<ServiceContinuity>('continuous');
  const [restoreSystemAccess, setRestoreSystemAccess] = useState(false);
  const [basicSalary, setBasicSalary] = useState<string>('');
  const [reason, setReason] = useState('');

  const lastWorkingDay = formatDate(
    employee.employmentDates?.lastWorkingDate ?? employee.employmentDates?.exitDate,
  );

  // Same validator the service runs, so an impossible date is refused
  // here rather than after the write is attempted.
  const validationErrors = useMemo(
    () =>
      reinstatementDate
        ? validateReinstatement(employee, {
            reinstatementDate: new Date(reinstatementDate).toISOString(),
            newStatus,
          })
        : [],
    [employee, reinstatementDate, newStatus],
  );

  const canSubmit =
    !!reinstatementDate &&
    reason.trim().length >= 10 &&
    validationErrors.length === 0 &&
    !loading;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    try {
      await reinstate({
        employeeId: employee.id,
        reinstatementDate: new Date(reinstatementDate).toISOString(),
        newStatus,
        serviceContinuity,
        reason: reason.trim(),
        basicSalary: basicSalary ? Number(basicSalary) : undefined,
        restoreSystemAccess,
      });
      onSuccess?.();
      onClose();
    } catch {
      // surfaced via `error` from the hook
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reinstate Employee</DialogTitle>
          <DialogDescription>
            {employee.fullName} ({employee.employeeNumber}) — currently{' '}
            <span className="font-medium">
              {EMPLOYMENT_STATUS_LABELS[employee.employmentStatus] || employee.employmentStatus}
            </span>
            , last worked {lastWorkingDay}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{describeCallableError(error, 'reinstate this person')}</AlertDescription>
            </Alert>
          )}

          {validationErrors.length > 0 && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{validationErrors.join(' ')}</AlertDescription>
            </Alert>
          )}

          <Alert>
            <History className="h-4 w-4" />
            <AlertDescription className="text-xs">
              The previous period of employment is kept as service history. Payslips
              already issued — including the final prorated month — are unchanged, and
              this employee keeps their employee number and year-to-date figures.
            </AlertDescription>
          </Alert>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="reinstatement-date">First day back</Label>
              <Input
                id="reinstatement-date"
                type="date"
                value={reinstatementDate}
                onChange={(e) => setReinstatementDate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Pay for this month is prorated from this day.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="reinstate-status">Returning as</Label>
              <Select
                value={newStatus}
                onValueChange={(v) => setNewStatus(v as 'active' | 'probation')}
              >
                <SelectTrigger id="reinstate-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="probation">Probation</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Both are paid in full; probation is a trial, not a lower rate.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="service-continuity">Prior service</Label>
            <Select
              value={serviceContinuity}
              onValueChange={(v) => setServiceContinuity(v as ServiceContinuity)}
            >
              <SelectTrigger id="service-continuity">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="continuous">
                  Counts — continuous service
                </SelectItem>
                <SelectItem value="break_in_service">
                  Does not count — break in service
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {serviceContinuity === 'continuous'
                ? 'Tenure runs from the original joining date: leave accrual, notice period and gratuity include the earlier years.'
                : 'Tenure restarts on the first day back. Earlier years no longer count towards leave accrual or notice period.'}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="reinstate-salary">Basic salary (optional)</Label>
            <Input
              id="reinstate-salary"
              type="number"
              min={0}
              placeholder={`Currently ${formatMoney(currentPay?.basicSalary ?? 0, FUNCTIONAL_CURRENCY)}`}
              value={basicSalary}
              onChange={(e) => setBasicSalary(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Leave blank to return on the previous rate. Changing it here applies from
              the next payroll run, not to past periods.
            </p>
          </div>

          <div className="flex items-start gap-2">
            <Checkbox
              id="restore-access"
              checked={restoreSystemAccess}
              onCheckedChange={(checked) => setRestoreSystemAccess(checked === true)}
              disabled={!employee.systemAccess}
            />
            <div className="grid gap-1 leading-none">
              <Label htmlFor="restore-access" className="text-sm font-normal">
                Restore system login
              </Label>
              <p className="text-xs text-muted-foreground">
                {employee.systemAccess
                  ? 'Re-enables the account that was deactivated at termination.'
                  : 'This employee has no system account.'}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="reinstate-reason">Reason for reinstatement</Label>
            <Textarea
              id="reinstate-reason"
              rows={3}
              placeholder="e.g. Rehired for the fabrication team after project restart"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              At least 10 characters — recorded on the audit trail.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Reinstate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default EmployeeReinstateDialog;
