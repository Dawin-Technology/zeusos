/**
 * FinalSettlementDialog.tsx
 *
 * What a leaver is owed, and what they still owe, decided before the
 * final payroll runs.
 *
 * Two things this screen refuses to do quietly:
 *
 *   - Encash zero leave because nobody entered a number. Leave balances
 *     are not maintained in this system (the `leave_balances` collection
 *     is empty and accrual has never run), so the days MUST come from a
 *     human. Leaving the field blank is recorded as "not decided" and the
 *     payslip says so; entering 0 is recorded as "confirmed none owed".
 *     Those are different facts and they are stored differently.
 *
 *   - Hide that the final pay may not cover the outstanding balances.
 *     The preview shows the shortfall as a debt to chase, because an
 *     advance that silently disappears looks exactly like a repaid one.
 */

import { useMemo, useState } from 'react';
import { Loader2, AlertCircle, Wallet, Info } from 'lucide-react';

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
import { Alert, AlertDescription } from '@/core/components/ui/alert';

import type { Employee } from '../../types/employee.types';
import { useEmployeePay } from '../../hooks/useEmployeePay';
import { getScheduledWorkingDaysInMonth } from '../../utils/work-schedule.utils';
import {
  computeLeaveEncashment,
  computeExitRecoveries,
  summariseFinalSettlement,
  type RecoverableBalance,
} from '../../payroll/utils/finalSettlement';
import { toDateOrNull } from '../../payroll/utils/firestoreDate';
import { useEmployeeActions } from '../../hooks/useEmployee';
import { formatMoney } from '@/shared/utils/money';
import { FUNCTIONAL_CURRENCY } from '@/shared/constants/functionalCurrency';
import { describeCallableError } from '@/shared/utils/callableError';

interface FinalSettlementDialogProps {
  open: boolean;
  employee: Employee;
  /**
   * Outstanding advances / loans for this employee. Passed in rather than
   * fetched so the dialog stays pure and the caller owns the query.
   */
  outstanding?: RecoverableBalance[];
  currentUserId: string;
  onClose: () => void;
  onSuccess?: () => void;
}

const ugx = (n: number) => formatMoney(Math.round(n), FUNCTIONAL_CURRENCY);

export function FinalSettlementDialog({
  open,
  employee,
  outstanding = [],
  currentUserId,
  onClose,
  onSuccess,
}: FinalSettlementDialogProps) {
  const { recordFinalSettlement, loading, error } = useEmployeeActions(currentUserId || 'system');

  const closedPeriod = useMemo(() => {
    const periods = employee.employmentPeriods ?? [];
    for (let i = periods.length - 1; i >= 0; i--) {
      if (periods[i].endDate || periods[i].exitDate) return periods[i];
    }
    return null;
  }, [employee.employmentPeriods]);

  const existing = closedPeriod?.finalSettlement;

  const [daysInput, setDaysInput] = useState<string>(
    typeof existing?.leaveDaysToEncash === 'number' ? String(existing.leaveDaysToEncash) : ''
  );
  const [recoverInFull, setRecoverInFull] = useState<boolean>(
    existing?.recoverBalancesInFull ?? true
  );
  const [notes, setNotes] = useState<string>(existing?.notes ?? '');

  const lastWorkingDate = toDateOrNull(
    closedPeriod?.endDate ?? closedPeriod?.exitDate ?? employee.employmentDates?.lastWorkingDate
  );

  // The settlement month is the month the employee actually left, so the
  // day rate uses that month's schedule rather than today's.
  const settlementMonth = lastWorkingDate ?? new Date();
  const scheduledWorkingDays = getScheduledWorkingDaysInMonth(
    employee.workSchedule,
    settlementMonth.getFullYear(),
    settlementMonth.getMonth() + 1
  );

  // Pay is read from its own record (services/employeePay.ts).
  const pay = useEmployeePay(employee);
  const basicSalary = pay?.basicSalary ?? 0;

  const preview = useMemo(() => {
    const trimmed = daysInput.trim();
    const days = trimmed === '' ? null : Number(trimmed);
    const encashment = computeLeaveEncashment({
      days: trimmed === '' || Number.isNaN(days as number) ? null : days,
      basicSalary,
      scheduledWorkingDays,
      source: 'manual',
    });

    // Rough view of what the final pay can bear. The payslip is the
    // authority — this is here so nobody is surprised by the result.
    const indicativeNet = basicSalary + encashment.amount;
    const recoveries = computeExitRecoveries(
      recoverInFull ? outstanding : [],
      indicativeNet
    );
    return summariseFinalSettlement(encashment, recoveries);
  }, [daysInput, basicSalary, scheduledWorkingDays, outstanding, recoverInFull]);

  const daysInvalid =
    daysInput.trim() !== '' &&
    (Number.isNaN(Number(daysInput)) || Number(daysInput) < 0);

  const handleSubmit = async () => {
    if (daysInvalid || loading) return;
    const trimmed = daysInput.trim();
    try {
      await recordFinalSettlement(employee.id, {
        ...(trimmed === '' ? {} : { leaveDaysToEncash: Number(trimmed) }),
        recoverBalancesInFull: recoverInFull,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(closedPeriod ? { periodId: closedPeriod.id } : {}),
      });
      onSuccess?.();
      onClose();
    } catch {
      // surfaced via `error` from the hook
    }
  };

  const totalOutstanding = outstanding.reduce((s, o) => s + o.balanceRemaining, 0);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Final Settlement</DialogTitle>
          <DialogDescription>
            {employee.fullName} ({employee.employeeNumber}) — last worked{' '}
            {lastWorkingDate ? lastWorkingDate.toISOString().slice(0, 10) : 'unknown'}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{describeCallableError(error, 'record the settlement')}</AlertDescription>
            </Alert>
          )}

          {!closedPeriod && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                This employee has no ended period of employment, so there is nothing to
                settle yet.
              </AlertDescription>
            </Alert>
          )}

          <Alert>
            <Info className="h-4 w-4" />
            <AlertDescription className="text-xs">
              Leave balances are not tracked in this system yet, so the encashable days
              have to be entered here. Leave the field blank if it has not been decided —
              the final payslip will flag it rather than paying nothing silently.
            </AlertDescription>
          </Alert>

          <div className="space-y-2">
            <Label htmlFor="encash-days">Leave days to encash</Label>
            <Input
              id="encash-days"
              type="number"
              min={0}
              step="0.5"
              placeholder="e.g. 12.5 — blank means not yet decided"
              value={daysInput}
              onChange={(e) => setDaysInput(e.target.value)}
            />
            {daysInvalid ? (
              <p className="text-xs text-destructive">Enter a number of days, or leave blank.</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Day rate: {ugx(preview.leaveEncashment.dailyRate)} — basic{' '}
                {ugx(basicSalary)} ÷ {scheduledWorkingDays} scheduled working days that
                month. Enter 0 to record that no leave is owed.
              </p>
            )}
          </div>

          <div className="rounded-lg border p-3 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <Wallet className="h-4 w-4" /> Leave encashment
              </span>
              <span className="font-semibold tabular-nums">
                {preview.leaveEncashment.source === 'unavailable'
                  ? 'not decided'
                  : ugx(preview.leaveEncashment.amount)}
              </span>
            </div>
            {outstanding.length > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span>Outstanding balances</span>
                <span className="font-semibold tabular-nums text-[var(--rag-amber)]">
                  −{ugx(totalOutstanding)}
                </span>
              </div>
            )}
          </div>

          {outstanding.length > 0 && (
            <div className="flex items-start gap-2">
              <Checkbox
                id="recover-full"
                checked={recoverInFull}
                onCheckedChange={(c) => setRecoverInFull(c === true)}
              />
              <div className="grid gap-1 leading-none">
                <Label htmlFor="recover-full" className="text-sm font-normal">
                  Recover the full outstanding balance on the final payslip
                </Label>
                <p className="text-xs text-muted-foreground">
                  There is no next payslip to take the rest from. Recovery is capped at the
                  final pay — anything left over is reported as a debt, never written off.
                </p>
              </div>
            </div>
          )}

          {preview.warnings.map((w) => (
            <Alert key={w} variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-xs">{w}</AlertDescription>
            </Alert>
          ))}

          <div className="space-y-2">
            <Label htmlFor="settlement-notes">Notes (optional)</Label>
            <Textarea
              id="settlement-notes"
              rows={2}
              placeholder="e.g. 12.5 days confirmed against the 2026 leave register"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!closedPeriod || daysInvalid || loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save settlement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default FinalSettlementDialog;
