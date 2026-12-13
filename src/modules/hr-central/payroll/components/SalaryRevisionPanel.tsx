/**
 * SalaryRevisionPanel.tsx
 *
 * Salary revisions for one employee, and the arrears they still owe.
 *
 * Pending arrears are money the business owes but has not paid, sitting
 * outside any payslip until the next period is calculated. That is worth
 * stating plainly rather than leaving to be inferred from a status column.
 */

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, Plus, TrendingUp, Check, X, Clock } from 'lucide-react';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/core/components/ui/card';
import { Button } from '@/core/components/ui/button';
import { Alert, AlertDescription } from '@/core/components/ui/alert';
import { Badge } from '@/core/components/ui/badge';

import { listSalaryRevisions, cancelSalaryRevision } from '../services/salary-revision.service';
import type { SalaryRevision } from '../types/payroll.types';
import { SalaryRevisionDialog } from './SalaryRevisionDialog';

interface SalaryRevisionPanelProps {
  employeeId: string;
  employeeName: string;
  currentBasicSalary: number;
  currentUserId: string;
}

const UGX = new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 });

function fmtDate(d: Date | undefined): string {
  if (!d) return '—';
  const date = d instanceof Date ? d : new Date(d);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function StatusBadge({ status }: { status: SalaryRevision['status'] }) {
  if (status === 'pending') {
    return (
      <Badge variant="outline" className="gap-1 text-amber-700 border-amber-300">
        <Clock className="h-3 w-3" />
        Unpaid
      </Badge>
    );
  }
  if (status === 'applied') {
    return (
      <Badge variant="outline" className="gap-1 text-emerald-700 border-emerald-300">
        <Check className="h-3 w-3" />
        Settled
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1 text-muted-foreground">
      <X className="h-3 w-3" />
      Cancelled
    </Badge>
  );
}

export function SalaryRevisionPanel({
  employeeId,
  employeeName,
  currentBasicSalary,
  currentUserId,
}: SalaryRevisionPanelProps) {
  const [revisions, setRevisions] = useState<SalaryRevision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    listSalaryRevisions(employeeId)
      .then(setRevisions)
      .catch((err) =>
        // Surface it. An empty list here would read as "no revisions",
        // which is a different fact from "could not load them".
        setError(err instanceof Error ? err.message : 'Failed to load salary revisions')
      )
      .finally(() => setLoading(false));
  }, [employeeId]);

  useEffect(load, [load]);

  const handleCancel = async (revision: SalaryRevision) => {
    const reason = window.prompt(
      `Cancel this revision (${UGX.format(revision.retroactiveAmount)} arrears)?\n\nReason:`
    );
    if (!reason || !reason.trim()) return;

    setCancelling(revision.id);
    setError(null);
    try {
      await cancelSalaryRevision(revision.id, reason.trim());
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel revision');
    } finally {
      setCancelling(null);
    }
  };

  const pending = (revisions ?? []).filter((r) => r.status === 'pending');
  const pendingTotal = pending.reduce((s, r) => s + (r.retroactiveAmount || 0), 0);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="text-lg">Salary Revisions</CardTitle>
          <CardDescription>
            Rate changes and the retroactive pay they owe. Arrears settle on the next payslip
            calculated — historical payslips are never rewritten.
          </CardDescription>
        </div>
        <Button size="sm" onClick={() => setDialogOpen(true)}>
          <Plus className="h-4 w-4 mr-1" />
          Record
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading revisions…
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!loading && !error && pendingTotal > 0 && (
          <Alert>
            <TrendingUp className="h-4 w-4" />
            <AlertDescription>
              <span className="font-medium">
                {UGX.format(pendingTotal)} in arrears is owed and unpaid.
              </span>{' '}
              It will be added to the next payslip calculated for this employee, taxed in that
              month.
            </AlertDescription>
          </Alert>
        )}

        {!loading && !error && revisions?.length === 0 && (
          <p className="text-sm text-muted-foreground py-2">
            No salary revisions recorded. A revision explains a rate change and settles any pay
            owed for periods before it was applied.
          </p>
        )}

        {!loading && !error && (revisions?.length ?? 0) > 0 && (
          <div className="space-y-3">
            {revisions!.map((r) => (
              <div key={r.id} className="rounded-md border p-3 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium tabular-nums">
                        {UGX.format(r.previousBasicSalary)} → {UGX.format(r.newBasicSalary)}
                      </span>
                      <StatusBadge status={r.status} />
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Effective {fmtDate(r.effectiveDate)} · {r.reason}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-semibold tabular-nums">
                      {UGX.format(r.retroactiveAmount)}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {r.retroactiveMonths} {r.retroactiveMonths === 1 ? 'month' : 'months'}
                    </div>
                  </div>
                </div>

                {(r.arrearsPeriods?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {r.arrearsPeriods!.map((p) => (
                      <span
                        key={p.period}
                        className="text-[11px] font-mono bg-muted px-1.5 py-0.5 rounded"
                      >
                        {p.period}: {UGX.format(p.amount)}
                      </span>
                    ))}
                  </div>
                )}

                {(r.arrearsGaps?.length ?? 0) > 0 && (
                  <p className="text-[11px] text-amber-700">
                    No payslip for {r.arrearsGaps!.join(', ')} — not included in the total.
                  </p>
                )}

                {r.status === 'applied' && r.appliedToPayrollPeriod && (
                  <p className="text-[11px] text-muted-foreground">
                    Settled on the {r.appliedToPayrollPeriod} payslip.
                  </p>
                )}

                {r.status === 'pending' && (
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs text-muted-foreground"
                      disabled={cancelling === r.id}
                      onClick={() => handleCancel(r)}
                    >
                      {cancelling === r.id && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {dialogOpen && (
        <SalaryRevisionDialog
          open={dialogOpen}
          employeeId={employeeId}
          employeeName={employeeName}
          currentBasicSalary={currentBasicSalary}
          currentUserId={currentUserId}
          onClose={() => setDialogOpen(false)}
          onSuccess={load}
        />
      )}
    </Card>
  );
}

export default SalaryRevisionPanel;
