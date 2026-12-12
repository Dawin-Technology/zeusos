/**
 * PayMovementPanel.tsx
 *
 * Answers "why did this person's pay change?" — a question the payslip list
 * cannot answer, because basic pay, overtime, advance recoveries and other
 * deductions all land in the same net figure.
 *
 * Basic pay is the baseline. A change in the contracted RATE is the
 * exceptional event — a revision, a correction, or a restatement of a period
 * that was already paid — and is surfaced above the table rather than left
 * to be spotted. Everything else is operational movement and is attributed
 * per period, largest effect on take-home first.
 *
 * Reads calculated payroll snapshots only; it never recomputes, so it always
 * reflects what each payslip actually paid.
 */

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, TrendingUp, TrendingDown, Minus } from 'lucide-react';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/core/components/ui/card';
import { Alert, AlertDescription } from '@/core/components/ui/alert';
import { Badge } from '@/core/components/ui/badge';

import { getPayrollHistory } from '../services/payroll-calculator.service';
import { buildMovementSeries, findRateChanges, type PayMovement } from '../utils/payMovement';

interface PayMovementPanelProps {
  employeeId: string;
  /** How many recent payslips to analyse. */
  limitCount?: number;
}

const UGX = new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 });

function signed(n: number): string {
  const rounded = Math.round(n);
  if (rounded === 0) return '0';
  return `${rounded > 0 ? '+' : '−'}${UGX.format(Math.abs(rounded))}`;
}

function monthLabel(year: number, month: number): string {
  return new Date(year, month - 1).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

function DeltaIcon({ amount }: { amount: number }) {
  const r = Math.round(amount);
  if (r > 0) return <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />;
  if (r < 0) return <TrendingDown className="h-3.5 w-3.5 text-red-600" />;
  return <Minus className="h-3.5 w-3.5 text-muted-foreground" />;
}

export function PayMovementPanel({ employeeId, limitCount = 12 }: PayMovementPanelProps) {
  const [series, setSeries] = useState<PayMovement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    getPayrollHistory(employeeId, { limitCount })
      .then((payrolls) => {
        if (cancelled) return;
        setSeries(buildMovementSeries(payrolls));
      })
      .catch((err) => {
        if (cancelled) return;
        // Surface the failure. A silent empty table here would read as
        // "this employee has no pay history", which is a different fact.
        setError(err instanceof Error ? err.message : 'Failed to load pay history');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [employeeId, limitCount]);

  // Newest first for reading; the series itself is chronological so deltas
  // compare against the correct neighbour.
  const rows = useMemo(() => (series ? [...series].reverse() : []), [series]);
  const rateChanges = useMemo(() => (series ? findRateChanges(series) : []), [series]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Pay Movement</CardTitle>
        <CardDescription>
          Basic pay is the baseline. Other movement comes from operations — overtime, advance
          recoveries and deductions applied during the period.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading pay history…
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!loading && !error && rows.length === 0 && (
          <p className="text-sm text-muted-foreground py-4">
            No calculated payslips for this employee yet.
          </p>
        )}

        {!loading && !error && rateChanges.length > 0 && (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              <span className="font-medium">
                Basic salary changed in {rateChanges.length}{' '}
                {rateChanges.length === 1 ? 'period' : 'periods'}.
              </span>{' '}
              Each is a revision, a correction, or a restatement of a period already paid.
              <ul className="mt-2 space-y-1">
                {rateChanges.map((c) => (
                  <li key={c.period} className="text-xs font-mono">
                    {c.period}: {UGX.format(c.from)} → {UGX.format(c.to)}{' '}
                    <span className={c.change >= 0 ? 'text-emerald-600' : 'text-red-600'}>
                      ({signed(c.change)})
                    </span>
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        {!loading && !error && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="text-left font-medium py-2 pr-3">Period</th>
                  <th className="text-right font-medium py-2 px-3">Basic rate</th>
                  <th className="text-right font-medium py-2 px-3">Gross</th>
                  <th className="text-right font-medium py-2 px-3">Net</th>
                  <th className="text-right font-medium py-2 px-3">Net change</th>
                  <th className="text-left font-medium py-2 pl-3">Why it moved</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.period} className="border-b last:border-0 align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {monthLabel(m.year, m.month)}
                        {m.basicRateChanged && (
                          <Badge variant="outline" className="text-[10px] px-1 py-0">
                            rate
                          </Badge>
                        )}
                      </div>
                      {m.prorationFactor !== 1 && (
                        <span className="text-[11px] text-muted-foreground">
                          part month ({Math.round(m.prorationFactor * 100)}%)
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {UGX.format(m.components.basicRate)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-muted-foreground">
                      {UGX.format(m.components.gross)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap font-medium">
                      {UGX.format(m.components.net)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {m.delta ? (
                        <span
                          className={
                            Math.round(m.delta.net) > 0
                              ? 'text-emerald-600'
                              : Math.round(m.delta.net) < 0
                                ? 'text-red-600'
                                : 'text-muted-foreground'
                          }
                        >
                          {signed(m.delta.net)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="py-2 pl-3">
                      {m.drivers.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {m.delta ? 'No change' : 'First period on record'}
                        </span>
                      ) : (
                        <ul className="space-y-0.5">
                          {m.drivers.map((d) => (
                            <li key={d.key} className="flex items-center gap-1.5 text-xs">
                              <DeltaIcon amount={d.amount} />
                              <span
                                className={
                                  d.key === 'basic_rate'
                                    ? 'font-medium text-foreground'
                                    : 'text-muted-foreground'
                                }
                              >
                                {d.label}
                              </span>
                              <span className="tabular-nums text-muted-foreground">
                                {signed(d.amount)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default PayMovementPanel;
