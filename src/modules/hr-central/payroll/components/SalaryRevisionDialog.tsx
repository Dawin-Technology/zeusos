/**
 * SalaryRevisionDialog.tsx
 *
 * Records a salary revision and the arrears it owes.
 *
 * The preview is deliberately not presented as an answer. Computed arrears
 * are only as good as the payslips they are derived from, and here they
 * demonstrably are not: periods restated to the new rate after being PAID
 * at the old one contribute nothing and look identical to periods paid
 * correctly. Against live data that was 793,886 computed where 3,969,430
 * was owed, with no error raised.
 *
 * So every period the computation skipped or could not see is surfaced as a
 * warning, and every amount stays editable. Editing switches the submission
 * to explicit per-period amounts, which is the correct path whenever the
 * stored history is not a faithful record of what was paid.
 */

import { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, Loader2, Plus, Trash2, Calculator } from 'lucide-react';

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
import { Alert, AlertDescription } from '@/core/components/ui/alert';
import { Badge } from '@/core/components/ui/badge';

import { createSalaryRevision, previewArrears } from '../services/salary-revision.service';
import type { ArrearsComputation } from '../utils/arrears';

interface SalaryRevisionDialogProps {
  open: boolean;
  employeeId: string;
  employeeName: string;
  /** Current basic pay, shown as the "from" figure. */
  currentBasicSalary: number;
  currentUserId: string;
  onClose: () => void;
  onSuccess?: () => void;
}

interface ArrearsRow {
  period: string;
  amount: number;
}

const UGX = new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 });

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Previous calendar month as YYYY-MM — the default arrears cut-off. */
function lastMonthKey(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function isPeriodKey(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function SalaryRevisionDialog({
  open,
  employeeId,
  employeeName,
  currentBasicSalary,
  currentUserId,
  onClose,
  onSuccess,
}: SalaryRevisionDialogProps) {
  const [newBasicSalary, setNewBasicSalary] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(todayIso());
  const [upTo, setUpTo] = useState(lastMonthKey());
  const [reason, setReason] = useState('');

  const [preview, setPreview] = useState<ArrearsComputation | null>(null);
  const [rows, setRows] = useState<ArrearsRow[]>([]);
  const [edited, setEdited] = useState(false);

  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedSalary = Number(newBasicSalary);
  const salaryValid = Number.isFinite(parsedSalary) && parsedSalary > 0;
  const upToValid = isPeriodKey(upTo);

  const rowsTotal = useMemo(
    () => rows.reduce((s, r) => s + (Number.isFinite(r.amount) ? r.amount : 0), 0),
    [rows]
  );

  const delta = salaryValid && currentBasicSalary ? parsedSalary - currentBasicSalary : null;

  const canPreview = salaryValid && !!effectiveDate && upToValid && !previewing;
  const canSubmit = salaryValid && !!effectiveDate && reason.trim().length >= 10 && !saving;

  const handlePreview = async () => {
    if (!canPreview) return;
    setPreviewing(true);
    setError(null);
    try {
      const [y, m] = upTo.split('-').map(Number);
      const result = await previewArrears(employeeId, parsedSalary, new Date(effectiveDate), {
        year: y,
        month: m,
      });
      setPreview(result);
      setRows(result.periods.map((p) => ({ period: p.period, amount: p.amount })));
      setEdited(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute arrears');
    } finally {
      setPreviewing(false);
    }
  };

  const updateRow = (index: number, patch: Partial<ArrearsRow>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setEdited(true);
  };

  const addRow = () => {
    setRows((prev) => [...prev, { period: '', amount: 0 }]);
    setEdited(true);
  };

  const removeRow = (index: number) => {
    setRows((prev) => prev.filter((_, i) => i !== index));
    setEdited(true);
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      const [y, m] = upTo.split('-').map(Number);
      const validRows = rows.filter((r) => isPeriodKey(r.period) && r.amount > 0);

      await createSalaryRevision(
        {
          employeeId,
          effectiveDate: new Date(effectiveDate),
          newBasicSalary: parsedSalary,
          reason: reason.trim(),
        },
        currentUserId || 'system',
        {
          upTo: upToValid ? { year: y, month: m } : undefined,
          previousBasicSalary: currentBasicSalary || undefined,
          // Any edit means the stored history is not trusted as the source.
          manualPeriods: edited && validRows.length > 0 ? validRows : undefined,
        }
      );
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record revision');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record salary revision</DialogTitle>
          <DialogDescription>
            {employeeName} — currently {UGX.format(currentBasicSalary)} basic. Periods already
            paid at the old rate are settled as arrears on the next payslip, not by rewriting
            them.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="rev-salary">New basic salary (UGX)</Label>
              <Input
                id="rev-salary"
                type="number"
                min={1}
                inputMode="numeric"
                value={newBasicSalary}
                onChange={(e) => {
                  setNewBasicSalary(e.target.value);
                  setPreview(null);
                  setRows([]);
                }}
                placeholder={UGX.format(currentBasicSalary)}
              />
              {delta !== null && delta !== 0 && (
                <p className="text-xs text-muted-foreground">
                  <span className={delta > 0 ? 'text-emerald-600' : 'text-red-600'}>
                    {delta > 0 ? '+' : '−'}
                    {UGX.format(Math.abs(delta))}
                  </span>{' '}
                  vs current
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="rev-effective">Effective from</Label>
              <Input
                id="rev-effective"
                type="date"
                value={effectiveDate}
                onChange={(e) => {
                  setEffectiveDate(e.target.value);
                  setPreview(null);
                  setRows([]);
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="rev-upto">Claim arrears up to (YYYY-MM)</Label>
            <Input
              id="rev-upto"
              value={upTo}
              onChange={(e) => {
                setUpTo(e.target.value);
                setPreview(null);
                setRows([]);
              }}
              placeholder="2026-05"
              className={upToValid ? '' : 'border-red-400'}
            />
            <p className="text-xs text-muted-foreground">
              The last period already paid at the old rate. Later periods get the new rate
              directly, so including them would pay the uplift twice.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={handlePreview}
            disabled={!canPreview}
            className="w-full"
          >
            {previewing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Calculator className="mr-2 h-4 w-4" />
            )}
            Calculate arrears
          </Button>

          {preview && (
            <div className="space-y-3 rounded-md border p-3">
              {preview.skipped.length > 0 && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    <span className="font-medium">
                      {preview.skipped.length}{' '}
                      {preview.skipped.length === 1 ? 'period already records' : 'periods already record'}{' '}
                      the new rate and contributed nothing.
                    </span>{' '}
                    If those months were actually PAID at the old rate and their payslips were
                    restated afterwards, this total is too low — enter the amounts manually
                    below.
                    <div className="mt-1 font-mono">
                      {preview.skipped.map((s) => `${s.period} (${UGX.format(s.paidRate)})`).join(', ')}
                    </div>
                  </AlertDescription>
                </Alert>
              )}

              {preview.gaps.length > 0 && (
                <Alert>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    <span className="font-medium">
                      No payslip exists for {preview.gaps.length}{' '}
                      {preview.gaps.length === 1 ? 'period' : 'periods'}
                    </span>{' '}
                    in this window, so nothing was computed for{' '}
                    {preview.gaps.length === 1 ? 'it' : 'them'}. Add the amounts manually if
                    arrears are owed.
                    <div className="mt-1 font-mono">
                      {preview.gaps.map((g) => g.period).join(', ')}
                    </div>
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex items-center justify-between">
                <Label className="text-sm">
                  Arrears by period
                  {edited && (
                    <Badge variant="outline" className="ml-2 text-[10px]">
                      manual
                    </Badge>
                  )}
                </Label>
                <Button type="button" variant="ghost" size="sm" onClick={addRow}>
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add period
                </Button>
              </div>

              {rows.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nothing computed. Add periods manually if arrears are owed.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {rows.map((row, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        value={row.period}
                        onChange={(e) => updateRow(i, { period: e.target.value })}
                        placeholder="2026-01"
                        className={`h-8 w-28 font-mono text-xs ${
                          isPeriodKey(row.period) ? '' : 'border-red-400'
                        }`}
                      />
                      <Input
                        type="number"
                        value={row.amount}
                        onChange={(e) => updateRow(i, { amount: Number(e.target.value) })}
                        className="h-8 flex-1 text-right tabular-nums"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => removeRow(i)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between border-t pt-2 text-sm">
                <span className="font-medium">Total arrears</span>
                <span className="font-semibold tabular-nums">{UGX.format(rowsTotal)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Taxable when paid — PAYE and NSSF apply in the month the arrears land, not in the
                months they cover.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="rev-reason">Reason</Label>
            <Textarea
              id="rev-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Promotion to senior grade, approved by MD, effective 1 January"
            />
            <p className="text-xs text-muted-foreground">At least 10 characters.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Record revision
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default SalaryRevisionDialog;
