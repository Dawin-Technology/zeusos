/**
 * EmployeeStatusDialog.tsx
 * shadcn/ui status-change dialog for the live HR employee detail page.
 *
 * Wraps the existing employeeService.changeEmployeeStatus / confirmEmployee logic
 * (validation, audit trail, business events, system-access deactivation) so the
 * routed page can confirm probation → permanent and end employment.
 *
 * Note: hr-central/components/employees/StatusChangeDialog.tsx is the MUI variant
 * used by the unrouted hr-central EmployeeDetail; this is its shadcn twin.
 */

import { useMemo, useState } from 'react';
import { Loader2, AlertCircle } from 'lucide-react';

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/core/components/ui/select';
import { Alert, AlertDescription } from '@/core/components/ui/alert';

import type { EmploymentStatus, TerminationReason } from '../../types/employee.types';
import {
  EMPLOYMENT_STATUS_LABELS,
  TERMINATION_REASON_LABELS,
  VALID_STATUS_TRANSITIONS,
} from '../../config/employee.constants';
import { useEmployeeActions } from '../../hooks/useEmployee';
import { describeCallableError } from '@/shared/utils/callableError';

export interface StatusDialogEmployee {
  id: string;
  employeeNumber: string;
  fullName: string;
  employmentStatus: EmploymentStatus;
}

interface EmployeeStatusDialogProps {
  open: boolean;
  employee: StatusDialogEmployee;
  /** Firebase Auth uid of the acting user (recorded on the audit trail). */
  currentUserId: string;
  /** Pre-select a target status when opened from a specific action. */
  presetStatus?: EmploymentStatus;
  onClose: () => void;
  onSuccess?: () => void;
}

// Statuses that require a termination reason + last working day.
const EXIT_STATUSES: EmploymentStatus[] = ['terminated', 'resigned', 'retired'];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function EmployeeStatusDialog({
  open,
  employee,
  currentUserId,
  presetStatus,
  onClose,
  onSuccess,
}: EmployeeStatusDialogProps) {
  const { changeStatus, loading, error } = useEmployeeActions(currentUserId || 'system');

  const validTransitions = useMemo(
    () => (VALID_STATUS_TRANSITIONS[employee.employmentStatus] || []) as EmploymentStatus[],
    [employee.employmentStatus]
  );

  const initialStatus =
    presetStatus && validTransitions.includes(presetStatus) ? presetStatus : '';

  const [newStatus, setNewStatus] = useState<EmploymentStatus | ''>(initialStatus);
  const [effectiveDate, setEffectiveDate] = useState<string>(todayIso());
  const [lastWorkingDate, setLastWorkingDate] = useState<string>('');
  const [terminationReason, setTerminationReason] = useState<TerminationReason | ''>('');
  const [reason, setReason] = useState('');

  const isExit = EXIT_STATUSES.includes(newStatus as EmploymentStatus);
  const isConfirmation = employee.employmentStatus === 'probation' && newStatus === 'active';

  const canSubmit =
    !!newStatus &&
    !!effectiveDate &&
    !!reason.trim() &&
    (!isExit || !!terminationReason) &&
    validTransitions.length > 0;

  const handleSubmit = async () => {
    if (!canSubmit || !newStatus) return;
    try {
      await changeStatus({
        employeeId: employee.id,
        newStatus: newStatus as EmploymentStatus,
        effectiveDate: new Date(effectiveDate).toISOString(),
        reason: reason.trim(),
        terminationReason: isExit && terminationReason ? terminationReason : undefined,
        lastWorkingDate:
          isExit && lastWorkingDate ? new Date(lastWorkingDate).toISOString() : undefined,
      });
      onSuccess?.();
      onClose();
    } catch {
      // surfaced via `error` from the hook
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isConfirmation ? 'Confirm Employment' : 'Change Employment Status'}
          </DialogTitle>
          <DialogDescription>
            {employee.fullName} ({employee.employeeNumber}) — currently{' '}
            <span className="font-medium">
              {EMPLOYMENT_STATUS_LABELS[employee.employmentStatus] || employee.employmentStatus}
            </span>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{describeCallableError(error, 'change the status')}</AlertDescription>
            </Alert>
          )}

          {validTransitions.length === 0 ? (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                No status changes are available from{' '}
                {EMPLOYMENT_STATUS_LABELS[employee.employmentStatus]} — this is a final state.
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="new-status">New status</Label>
                <Select
                  value={newStatus}
                  onValueChange={(v) => {
                    setNewStatus(v as EmploymentStatus);
                    if (!EXIT_STATUSES.includes(v as EmploymentStatus)) {
                      setTerminationReason('');
                      setLastWorkingDate('');
                    }
                  }}
                >
                  <SelectTrigger id="new-status">
                    <SelectValue placeholder="Select a status" />
                  </SelectTrigger>
                  <SelectContent>
                    {validTransitions.map((status) => (
                      <SelectItem key={status} value={status}>
                        {EMPLOYMENT_STATUS_LABELS[status] || status}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {isConfirmation && (
                  <p className="text-xs text-muted-foreground">
                    Confirming sets employment type to Permanent and records the confirmation date.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="effective-date">Effective date</Label>
                <Input
                  id="effective-date"
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                />
              </div>

              {isExit && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="termination-reason">Reason for exit</Label>
                    <Select
                      value={terminationReason}
                      onValueChange={(v) => setTerminationReason(v as TerminationReason)}
                    >
                      <SelectTrigger id="termination-reason">
                        <SelectValue placeholder="Select a reason" />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(TERMINATION_REASON_LABELS).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="last-working-date">Last working day</Label>
                    <Input
                      id="last-working-date"
                      type="date"
                      value={lastWorkingDate}
                      onChange={(e) => setLastWorkingDate(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      Leave blank to use the effective date. System login will be deactivated.
                    </p>
                  </div>
                </>
              )}

              <div className="space-y-2">
                <Label htmlFor="status-reason">Notes</Label>
                <Textarea
                  id="status-reason"
                  rows={3}
                  placeholder={
                    isConfirmation
                      ? 'e.g. Probation completed successfully'
                      : 'Reason for this change (recorded on the audit trail)'
                  }
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit || loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isConfirmation ? 'Confirm Employee' : 'Apply Change'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default EmployeeStatusDialog;
