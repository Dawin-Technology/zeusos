/**
 * AdvanceScheduleDialog
 *
 * Month-by-month amortisation calendar for a single salary advance.
 * Requested by Finance so they can see the repayment schedule spread over
 * the calendar — which months are already recovered, which are due, and
 * when the advance is expected to clear.
 *
 * Read-only. All figures come from the pure `buildAmortisationSchedule`
 * helper (planned installments blended with the actual recovery ledger),
 * so this component holds no business logic of its own.
 */

import { useMemo } from 'react';
import { CalendarClock, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { Badge } from '@/core/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/core/components/ui/table';
import type { SalaryAdvance } from '../types/payroll-records.types';
import {
  buildAmortisationSchedule,
  formatMonthLabel,
  type AmortisationRowStatus,
} from '../services/advance-schedule';

interface Props {
  advance: SalaryAdvance | null;
  onClose: () => void;
}

function formatCurrency(amount: number): string {
  return `UGX ${Math.round(amount).toLocaleString()}`;
}

const STATUS_META: Record<
  AmortisationRowStatus,
  { label: string; className: string; icon: React.ReactNode }
> = {
  paid: {
    label: 'Recovered',
    className: 'bg-green-100 text-green-700',
    icon: <CheckCircle2 className="h-3 w-3" />,
  },
  due: {
    label: 'Due',
    className: 'bg-amber-100 text-amber-700',
    icon: <AlertTriangle className="h-3 w-3" />,
  },
  scheduled: {
    label: 'Scheduled',
    className: 'bg-slate-100 text-slate-600',
    icon: <Clock className="h-3 w-3" />,
  },
};

export function AdvanceScheduleDialog({ advance, onClose }: Props) {
  const schedule = useMemo(
    () => (advance ? buildAmortisationSchedule(advance) : null),
    [advance],
  );

  const recoveredPct = useMemo(() => {
    if (!schedule || schedule.principal <= 0) return 0;
    return Math.round((schedule.totalRecovered / schedule.principal) * 100);
  }, [schedule]);

  if (!advance || !schedule) return null;

  return (
    <Dialog open={!!advance} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-primary" />
            Amortisation schedule — {advance.employeeName}
          </DialogTitle>
          <DialogDescription>
            {formatCurrency(schedule.principal)} over {advance.repaymentMonths}{' '}
            {advance.repaymentMonths === 1 ? 'month' : 'months'} from{' '}
            {schedule.startMonth ? formatMonthLabel(schedule.startMonth) : '—'}
            {schedule.expectedCompletionMonth && (
              <> · expected clear {formatMonthLabel(schedule.expectedCompletionMonth)}</>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Summary strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryStat label="Principal" value={formatCurrency(schedule.principal)} />
          <SummaryStat
            label="Recovered"
            value={formatCurrency(schedule.totalRecovered)}
            sub={`${recoveredPct}%`}
            tone="positive"
          />
          <SummaryStat
            label="Outstanding"
            value={formatCurrency(schedule.balanceRemaining)}
            tone="negative"
          />
          <SummaryStat
            label="Monthly"
            value={formatCurrency(advance.monthlyDeduction)}
          />
        </div>

        {schedule.totalPlanned !== schedule.principal && (
          <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>
              The planned installments total {formatCurrency(schedule.totalPlanned)}, which differs
              from the principal {formatCurrency(schedule.principal)}. Check the monthly deduction
              and repayment months on this advance.
            </span>
          </div>
        )}

        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-10">#</TableHead>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Opening</TableHead>
                <TableHead className="text-right">Planned</TableHead>
                <TableHead className="text-right">Actual</TableHead>
                <TableHead className="text-right">Closing</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {schedule.rows.map((row) => {
                const meta = STATUS_META[row.status];
                return (
                  <TableRow key={row.month}>
                    <TableCell className="text-muted-foreground">{row.index}</TableCell>
                    <TableCell className="font-medium">{row.monthLabel}</TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {formatCurrency(row.openingBalance)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {formatCurrency(row.plannedDeduction)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {row.actualDeduction != null ? (
                        <span className="text-green-700">{formatCurrency(row.actualDeduction)}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs font-semibold">
                      {formatCurrency(row.closingBalance)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className={`${meta.className} flex items-center gap-1 w-fit`}
                      >
                        {meta.icon}
                        {meta.label}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <p className="text-[11px] text-muted-foreground">
          Past months show the recovery actually deducted in that payroll run. Future months show the
          scheduled installment. The closing balance follows actuals where recorded and the plan
          thereafter.
        </p>
      </DialogContent>
    </Dialog>
  );
}

function SummaryStat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'positive' | 'negative';
}) {
  const toneClass =
    tone === 'positive' ? 'text-green-700' : tone === 'negative' ? 'text-red-600' : 'text-foreground';
  return (
    <div className="rounded-md border bg-card p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`text-sm font-semibold ${toneClass}`}>
        {value}
        {sub && <span className="ml-1 text-xs font-normal text-muted-foreground">{sub}</span>}
      </p>
    </div>
  );
}

export default AdvanceScheduleDialog;
