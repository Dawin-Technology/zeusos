/**
 * Records a statutory remittance (PAYE, NSSF or LST paid over) for a batch's
 * company and month, and lists what is already recorded. One record per
 * company, month and tax; written by the `payrollFinanceAction` callable.
 */

import { useCallback, useEffect, useState } from 'react';
import { Receipt } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/core/components/ui/select';
import { describeCallableError } from '@/shared/utils/callableError';
import { formatMoney } from '@/shared/utils/money';
import { FUNCTIONAL_CURRENCY } from '@/shared/constants/functionalCurrency';
import { PersonName } from '@/shared/people';
import { employeeCompanyLabel } from '../../config/employee.constants';
import { toDateOrNull } from '../utils/firestoreDate';
import {
  listRemittances,
  recordRemittance,
  REMITTANCE_TAX_LABELS,
  REMITTANCE_TAX_TYPES,
  type PayrollRemittance,
  type RemittanceTaxType,
} from '../services/payroll-finance.service';

interface BatchLike {
  id: string;
  subsidiaryId: string;
  subsidiaryName?: string;
  year: number;
  month: number;
  totalPAYE: number;
  totalNSSFEmployee: number;
  totalNSSFEmployer: number;
  totalLST: number;
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const money = (n: number) => formatMoney(n, FUNCTIONAL_CURRENCY);

export function RecordRemittanceDialog({ batch }: { batch: BatchLike }) {
  const period = `${batch.year}-${String(batch.month).padStart(2, '0')}`;
  const defaults: Record<RemittanceTaxType, number> = {
    paye: batch.totalPAYE || 0,
    nssf: (batch.totalNSSFEmployee || 0) + (batch.totalNSSFEmployer || 0),
    lst: batch.totalLST || 0,
  };

  const [recorded, setRecorded] = useState<PayrollRemittance[]>([]);
  const [open, setOpen] = useState(false);
  const [taxType, setTaxType] = useState<RemittanceTaxType>('paye');
  const [amount, setAmount] = useState<number>(defaults.paye);
  const [paidAt, setPaidAt] = useState<string>(todayStr());
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    listRemittances(batch.subsidiaryId, period).then(setRecorded).catch(() => setRecorded([]));
  }, [batch.subsidiaryId, period]);
  useEffect(load, [load]);

  const outstanding = REMITTANCE_TAX_TYPES.filter((t) => !recorded.some((r) => r.taxType === t));

  const openDialog = () => {
    const first = outstanding[0] ?? 'paye';
    setTaxType(first);
    setAmount(defaults[first]);
    setError(null);
    setOpen(true);
  };

  const handleSave = async () => {
    if (!amount || amount <= 0) return setError('Enter the amount paid.');
    if (reference.trim().length < 3) return setError('Enter the payment reference.');
    setSaving(true);
    setError(null);
    try {
      await recordRemittance({ subsidiaryId: batch.subsidiaryId, period, taxType, amount, paidAt, reference: reference.trim(), batchId: batch.id });
      setOpen(false);
      setReference('');
      load();
    } catch (e) {
      setError(describeCallableError(e, 'record the remittance'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-4 space-y-2" data-testid="remittances">
      {recorded.length > 0 && (
        <ul className="m-0 list-none p-0 text-[12.5px]">
          {recorded.map((r) => {
            const paid = toDateOrNull(r.paidAt);
            return (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 py-1" style={{ color: 'var(--fg-secondary)' }}>
                <span className="font-medium" style={{ color: 'var(--fg-primary)' }}>{REMITTANCE_TAX_LABELS[r.taxType]}</span>
                <span className="tabular-nums">{money(r.amount)}</span>
                <span>paid {paid ? paid.toLocaleDateString('en-GB') : ''}</span>
                <span>ref {r.reference}</span>
                <span>by <PersonName id={r.createdBy} /></span>
              </li>
            );
          })}
        </ul>
      )}
      {outstanding.length > 0 && (
        <Button variant="outline" size="sm" onClick={openDialog}>
          <Receipt className="h-4 w-4 mr-2" />
          Record remittance
        </Button>
      )}

      <Dialog open={open} onOpenChange={(o) => { if (!o) { setOpen(false); setError(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record statutory remittance</DialogTitle>
            <DialogDescription>
              {batch.subsidiaryName || employeeCompanyLabel(batch.subsidiaryId)}, {period}. Records that this tax has
              been paid over. It cannot be edited afterwards.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium" htmlFor="remit-tax">Tax</label>
              <Select value={taxType} onValueChange={(v) => { setTaxType(v as RemittanceTaxType); setAmount(defaults[v as RemittanceTaxType]); }}>
                <SelectTrigger id="remit-tax" className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {outstanding.map((t) => (
                    <SelectItem key={t} value={t}>{REMITTANCE_TAX_LABELS[t]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium" htmlFor="remit-amount">Amount ({FUNCTIONAL_CURRENCY})</label>
                <Input id="remit-amount" type="number" value={amount || ''} onChange={(e) => setAmount(Number(e.target.value) || 0)} className="mt-1" />
                <p className="text-[11px] text-muted-foreground mt-1">Batch total: {money(defaults[taxType])}</p>
              </div>
              <div>
                <label className="text-sm font-medium" htmlFor="remit-date">Date paid</label>
                <Input id="remit-date" type="date" value={paidAt} max={todayStr()} onChange={(e) => setPaidAt(e.target.value)} className="mt-1" />
              </div>
            </div>

            <div>
              <label className="text-sm font-medium" htmlFor="remit-ref">Payment reference</label>
              <Input id="remit-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="URA PRN or receipt number" className="mt-1" />
            </div>

            {error && <p className="text-sm" style={{ color: 'var(--rag-red)' }}>{error}</p>}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Record remittance'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default RecordRemittanceDialog;
