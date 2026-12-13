/**
 * Consultants are on the register but off payroll: their month is a payable
 * with withholding tax, never a payslip. This card lists the consultants the
 * payroll preview leaves out and raises their fees for the selected month.
 */
import { useState } from 'react';
import { Briefcase, Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/core/components/ui/card';
import { Button } from '@/core/components/ui/button';
import { RagBadge } from '@/shared/components/data-display';
import { describeCallableError } from '@/shared/utils/callableError';
import {
  CONSULTANT_WHT_RATE_PERCENT as WHT_RATE,
  generateConsultantFees,
  type ConsultantFeesResult,
} from '../services/payroll-finance.service';

export interface ConsultantRow {
  id: string;
  fullName: string;
  title?: string;
  monthlyFee: number;
}

interface Props {
  consultants: ConsultantRow[];
  /** The company in view; absent means every company. */
  subsidiaryId: string | null | undefined;
  /** YYYY-MM */
  period: string;
  formatCurrency: (n: number) => string;
}

type Outcome = { tone: 'green' | 'blue' | 'amber'; label: string; reason?: string };

function outcomeOf(results: ConsultantFeesResult | null, employeeId: string): Outcome | null {
  if (!results) return null;
  if (results.created.some((r) => r.employeeId === employeeId)) return { tone: 'green', label: 'Raised' };
  if (results.existing.some((r) => r.employeeId === employeeId)) return { tone: 'blue', label: 'Already raised' };
  const skipped = results.skipped.find((r) => r.employeeId === employeeId);
  return skipped ? { tone: 'amber', label: 'Skipped', reason: skipped.reason } : null;
}

export function ConsultantFeesCard({ consultants, subsidiaryId, period, formatCurrency }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<ConsultantFeesResult | null>(null);

  if (consultants.length === 0) return null;

  const [y, m] = period.split('-').map(Number);
  const periodLabel = new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  const gross = consultants.reduce((s, c) => s + c.monthlyFee, 0);
  const wht = Math.round((gross * WHT_RATE) / 100);

  const handleGenerate = async () => {
    setBusy(true);
    setError(null);
    try {
      setResults(await generateConsultantFees(y, m, subsidiaryId));
    } catch (e) {
      setError(describeCallableError(e, 'raise the consultant fees'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card data-testid="consultant-fees-card">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <Briefcase className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              Consultant fees
            </CardTitle>
            <CardDescription>
              Paid by finance with {WHT_RATE}% withholding tax, not on the payslip run. Raising {periodLabel} puts one
              payable per consultant in the finance queue. Raising it again changes nothing.
            </CardDescription>
          </div>
          <Button size="sm" onClick={handleGenerate} disabled={busy}>
            {busy && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
            Raise {periodLabel} fees
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--fg-tertiary)' }}>
              <th className="py-1.5 pr-3 font-medium">Consultant</th>
              <th className="py-1.5 pr-3 font-medium text-right">Monthly fee</th>
              <th className="py-1.5 pr-3 font-medium text-right">Withheld {WHT_RATE}%</th>
              <th className="py-1.5 pr-3 font-medium text-right">Net payable</th>
              <th className="py-1.5 font-medium">{results ? 'Result' : ''}</th>
            </tr>
          </thead>
          <tbody>
            {consultants.map((c) => {
              const w = Math.round((c.monthlyFee * WHT_RATE) / 100);
              const r = outcomeOf(results, c.id);
              return (
                <tr key={c.id} className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-2 pr-3">
                    <p className="m-0 font-medium" style={{ color: 'var(--fg-primary)' }}>{c.fullName}</p>
                    {c.title && <p className="m-0 text-[11.5px]" style={{ color: 'var(--fg-tertiary)' }}>{c.title}</p>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatCurrency(c.monthlyFee)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums" style={{ color: 'var(--fg-secondary)' }}>−{formatCurrency(w)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-medium">{formatCurrency(c.monthlyFee - w)}</td>
                  <td className="py-2">
                    {r && (
                      <span className="inline-flex items-center gap-2">
                        <RagBadge tone={r.tone}>{r.label}</RagBadge>
                        {r.reason && <span className="text-[11.5px]" style={{ color: 'var(--fg-tertiary)' }}>{r.reason}</span>}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t" style={{ borderColor: 'var(--border-default)' }}>
              <td className="py-2 pr-3 font-medium">{consultants.length} consultant{consultants.length === 1 ? '' : 's'}</td>
              <td className="py-2 pr-3 text-right tabular-nums font-medium">{formatCurrency(gross)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">−{formatCurrency(wht)}</td>
              <td className="py-2 pr-3 text-right tabular-nums font-semibold">{formatCurrency(gross - wht)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
        {error && <p className="mt-2 text-[12.5px]" style={{ color: 'var(--rag-red)' }}>{error}</p>}
      </CardContent>
    </Card>
  );
}

export default ConsultantFeesCard;
