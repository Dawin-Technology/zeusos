/**
 * EmployeeTransferDialog.tsx
 * shadcn/ui promotion / transfer dialog for the live HR employee detail page.
 *
 * Wraps employeeService.transferEmployee (validation, audit trail, business
 * event, manager direct-report bookkeeping) so a promotion can be recorded
 * through the supported path instead of by hand-editing salary on the
 * employee form — which is what produced an unreconstructable pay history.
 *
 * Sibling of EmployeeStatusDialog, which covers the status side of the
 * lifecycle (confirmation, exit).
 */

import { useMemo, useState } from 'react';
import { Loader2, AlertCircle, TrendingUp } from 'lucide-react';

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
import { Switch } from '@/core/components/ui/switch';

import type { TransferEmployeeInput } from '../../types/employee.types';
import { DEPARTMENT_OPTIONS } from '../../config/employee.constants';
import { useEmployeeActions } from '../../hooks/useEmployee';
import { formatMoney } from '@/shared/utils/money';
import { FUNCTIONAL_CURRENCY } from '@/shared/constants/functionalCurrency';
import { describeCallableError } from '@/shared/utils/callableError';

type TransferType = TransferEmployeeInput['transferType'];

const TRANSFER_TYPE_LABELS: Record<TransferType, string> = {
  promotion: 'Promotion',
  lateral_move: 'Lateral move',
  demotion: 'Demotion',
  relocation: 'Relocation',
};

export interface TransferDialogEmployee {
  id: string;
  employeeNumber: string;
  fullName: string;
  currentTitle?: string;
  currentDepartmentId?: string;
  /** Current basic pay, read from the employee's customFields. */
  currentBasicSalary?: number;
}

interface EmployeeTransferDialogProps {
  open: boolean;
  employee: TransferDialogEmployee;
  /** Firebase Auth uid of the acting user (recorded on the audit trail). */
  currentUserId: string;
  /** Pre-select a transfer type when opened from a specific action. */
  presetType?: TransferType;
  onClose: () => void;
  onSuccess?: () => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const money = (n: number) => formatMoney(n, FUNCTIONAL_CURRENCY, { code: 'none' });

export function EmployeeTransferDialog({
  open,
  employee,
  currentUserId,
  presetType = 'promotion',
  onClose,
  onSuccess,
}: EmployeeTransferDialogProps) {
  const { transferEmployee, loading, error } = useEmployeeActions(currentUserId || 'system');

  const [transferType, setTransferType] = useState<TransferType>(presetType);
  const [effectiveDate, setEffectiveDate] = useState<string>(todayIso());
  const [newTitle, setNewTitle] = useState('');
  const [newDepartmentId, setNewDepartmentId] = useState('');
  const [newGradeLevel, setNewGradeLevel] = useState('');
  const [changesPay, setChangesPay] = useState(presetType === 'promotion');
  const [newBaseSalary, setNewBaseSalary] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');

  const currentSalary = employee.currentBasicSalary ?? 0;
  const parsedSalary = Number(newBaseSalary);
  const salaryIsValid = Number.isFinite(parsedSalary) && parsedSalary > 0;

  const delta = useMemo(() => {
    if (!salaryIsValid || !currentSalary) return null;
    const diff = parsedSalary - currentSalary;
    const pct = (diff / currentSalary) * 100;
    return { diff, pct };
  }, [parsedSalary, salaryIsValid, currentSalary]);

  // Mirrors the service's own refine(): at least one actual change, plus a
  // reason. Pay-change fields are only required when the toggle is on.
  const hasPositionChange = !!(newTitle.trim() || newDepartmentId || newGradeLevel.trim());
  const hasPayChange = changesPay && salaryIsValid;

  const canSubmit =
    !!effectiveDate &&
    reason.trim().length >= 10 &&
    (hasPositionChange || hasPayChange) &&
    (!changesPay || (salaryIsValid && changeReason.trim().length >= 10));

  const handleSubmit = async () => {
    if (!canSubmit) return;
    try {
      await transferEmployee({
        employeeId: employee.id,
        transferType,
        effectiveDate: new Date(effectiveDate).toISOString(),
        newTitle: newTitle.trim() || undefined,
        newDepartmentId: (newDepartmentId || undefined) as TransferEmployeeInput['newDepartmentId'],
        newGradeLevel: newGradeLevel.trim() || undefined,
        salaryChange: hasPayChange
          ? { newBaseSalary: parsedSalary, changeReason: changeReason.trim() }
          : undefined,
        reason: reason.trim(),
        notes: notes.trim() || undefined,
      });
      onSuccess?.();
      onClose();
    } catch {
      // surfaced via `error` from the hook
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4" />
            {TRANSFER_TYPE_LABELS[transferType]}
          </DialogTitle>
          <DialogDescription>
            {employee.fullName} ({employee.employeeNumber})
            {employee.currentTitle ? ` — currently ${employee.currentTitle}` : ''}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{describeCallableError(error, 'save the change')}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="transfer-type">Type</Label>
            <Select value={transferType} onValueChange={(v) => setTransferType(v as TransferType)}>
              <SelectTrigger id="transfer-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TRANSFER_TYPE_LABELS) as TransferType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TRANSFER_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="transfer-effective-date">Effective date</Label>
            <Input
              id="transfer-effective-date"
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="transfer-title">New job title</Label>
            <Input
              id="transfer-title"
              placeholder={employee.currentTitle || 'e.g. Senior Joinery Technician'}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Leave blank to keep the current title.</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="transfer-department">New department</Label>
              <Select value={newDepartmentId} onValueChange={setNewDepartmentId}>
                <SelectTrigger id="transfer-department">
                  <SelectValue placeholder="Unchanged" />
                </SelectTrigger>
                <SelectContent>
                  {DEPARTMENT_OPTIONS.map((dept) => (
                    <SelectItem key={dept.id} value={dept.id}>
                      {dept.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="transfer-grade">New grade</Label>
              <Input
                id="transfer-grade"
                placeholder="Unchanged"
                value={newGradeLevel}
                onChange={(e) => setNewGradeLevel(e.target.value)}
              />
            </div>
          </div>

          <div className="rounded-md border p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="transfer-changes-pay">Also change pay</Label>
                <p className="text-xs text-muted-foreground">
                  Records the raise against this {TRANSFER_TYPE_LABELS[transferType].toLowerCase()}.
                </p>
              </div>
              <Switch
                id="transfer-changes-pay"
                checked={changesPay}
                onCheckedChange={setChangesPay}
              />
            </div>

            {changesPay && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="transfer-salary">New basic salary ({FUNCTIONAL_CURRENCY})</Label>
                  <Input
                    id="transfer-salary"
                    type="number"
                    min={1}
                    inputMode="numeric"
                    placeholder={currentSalary ? money(currentSalary) : 'e.g. 1200000'}
                    value={newBaseSalary}
                    onChange={(e) => setNewBaseSalary(e.target.value)}
                  />
                  {currentSalary > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Current basic: {money(currentSalary)}
                      {delta && (
                        <>
                          {' → '}
                          <span className={delta.diff >= 0 ? 'text-[var(--rag-green)]' : 'text-[var(--rag-red)]'}>
                            {delta.diff >= 0 ? '+' : '−'}
                            {money(Math.abs(delta.diff))} ({delta.pct >= 0 ? '+' : '−'}
                            {Math.abs(delta.pct).toFixed(1)}%)
                          </span>
                        </>
                      )}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="transfer-pay-reason">Reason for the pay change</Label>
                  <Input
                    id="transfer-pay-reason"
                    placeholder="e.g. Promotion to senior grade, approved by MD"
                    value={changeReason}
                    onChange={(e) => setChangeReason(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    At least 10 characters. Recorded on the audit trail with the effective date.
                  </p>
                </div>

                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    Pay takes effect from the next payroll period calculated, not from the
                    effective date above — payroll cannot yet resolve salary as-of a date. Any
                    difference for {effectiveDate || 'the effective date'} onward needs a separate
                    back-pay adjustment.
                  </AlertDescription>
                </Alert>
              </>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="transfer-reason">Reason for this {TRANSFER_TYPE_LABELS[transferType].toLowerCase()}</Label>
            <Textarea
              id="transfer-reason"
              rows={2}
              placeholder="Recorded on the audit trail (at least 10 characters)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="transfer-notes">Notes (optional)</Label>
            <Textarea
              id="transfer-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit || loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Record {TRANSFER_TYPE_LABELS[transferType]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default EmployeeTransferDialog;
