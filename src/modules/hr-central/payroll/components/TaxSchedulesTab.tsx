/**
 * Tax Schedules Tab
 *
 * Finance-facing review + editor for the PAYE and LST band tables (and the
 * LST spread). Edits persist to `payrollTaxConfig/UG` via tax-config.service
 * and take effect on the next calculated payroll batch. Lower bounds flow
 * automatically from the previous band's upper bound so the schedule is always
 * contiguous; only Finance/Admin can save.
 */
import { useEffect, useMemo, useState } from 'react';
import { Percent, Landmark, Plus, Trash2, RotateCcw, Save, Lock, Info } from 'lucide-react';
import { useUserModules } from '@/hooks/useUserModules';
import { useCurrentUserId } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/core/components/ui/card';
import { Button } from '@/core/components/ui/button';
import { Badge } from '@/core/components/ui/badge';
import { Input } from '@/core/components/ui/input';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/core/components/ui/table';
import {
  getActiveTaxConfig,
  getDefaultTaxConfig,
  saveTaxConfig,
  validateTaxConfig,
  toRuntimeBands,
  type PayrollTaxConfig,
} from '../services/tax-config.service';
import { calculatePAYE, calculateLST } from '../utils/tax-calculator';

const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString()}`;
const genId = () => `band_${Math.random().toString(36).slice(2, 8)}`;

/** Recompute lower bounds so bands sit flush (band0 from 0, others from prev upper+1). */
function normalizePaye(bands: PayrollTaxConfig['payeBands']): PayrollTaxConfig['payeBands'] {
  return bands.map((b, i) => ({
    ...b,
    minAmount: i === 0 ? 0 : (bands[i - 1].maxAmount ?? 0) + 1,
    maxAmount: i === bands.length - 1 ? null : b.maxAmount,
  }));
}
function normalizeLst(bands: PayrollTaxConfig['lstBands']): PayrollTaxConfig['lstBands'] {
  return bands.map((b, i) => ({
    ...b,
    minAnnualIncome: i === 0 ? 0 : (bands[i - 1].maxAnnualIncome ?? 0) + 1,
    maxAnnualIncome: i === bands.length - 1 ? null : b.maxAnnualIncome,
  }));
}

const upperLabel = (max: number | null) => (max === null ? 'and above' : ugx(max));

export default function TaxSchedulesTab() {
  const { isAdmin, allAccessibleModuleIds } = useUserModules();
  const userId = useCurrentUserId();
  const canEdit = isAdmin || allAccessibleModuleIds.includes('finance');

  const [draft, setDraft] = useState<PayrollTaxConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [previewGross, setPreviewGross] = useState(500_000);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await getActiveTaxConfig(true);
        if (!cancelled) setDraft(cfg);
      } catch {
        if (!cancelled) setDraft(getDefaultTaxConfig());
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const validation = useMemo(() => (draft ? validateTaxConfig(draft) : { valid: false, errors: [] }), [draft]);

  const preview = useMemo(() => {
    if (!draft) return null;
    const { payeBands, lstBands, lstInstallmentsPerYear } = toRuntimeBands(draft);
    return {
      paye: calculatePAYE(Math.max(0, previewGross), payeBands),
      lst: calculateLST(Math.max(0, previewGross), { bands: lstBands, installmentsPerYear: lstInstallmentsPerYear }),
    };
  }, [draft, previewGross]);

  const dirtyGuard = () => { setSavedMsg(null); setError(null); };

  // ---- PAYE editors ----
  const setPaye = (next: PayrollTaxConfig['payeBands']) => {
    dirtyGuard();
    setDraft(d => d && { ...d, source: 'custom', payeBands: normalizePaye(next) });
  };
  const editPayeMax = (i: number, v: string) =>
    setPaye(draft!.payeBands.map((b, j) => j === i ? { ...b, maxAmount: v === '' ? 0 : Number(v) } : b));
  const editPayeRate = (i: number, v: string) =>
    setPaye(draft!.payeBands.map((b, j) => j === i ? { ...b, rate: (Number(v) || 0) / 100 } : b));
  const editPayeLabel = (i: number, v: string) =>
    setPaye(draft!.payeBands.map((b, j) => j === i ? { ...b, label: v } : b));
  const addPaye = () => {
    const b = draft!.payeBands;
    const lastBounded = b.length >= 2 ? (b[b.length - 2].maxAmount ?? 0) : 0;
    const inserted = { id: genId(), label: 'New band', minAmount: 0, maxAmount: lastBounded + 100_000, rate: 0.1 };
    setPaye([...b.slice(0, b.length - 1), inserted, b[b.length - 1]]);
  };
  const removePaye = (i: number) => setPaye(draft!.payeBands.filter((_, j) => j !== i));

  // ---- LST editors ----
  const setLst = (next: PayrollTaxConfig['lstBands']) => {
    dirtyGuard();
    setDraft(d => d && { ...d, source: 'custom', lstBands: normalizeLst(next) });
  };
  const editLstMax = (i: number, v: string) =>
    setLst(draft!.lstBands.map((b, j) => j === i ? { ...b, maxAnnualIncome: v === '' ? 0 : Number(v) } : b));
  const editLstTax = (i: number, v: string) =>
    setLst(draft!.lstBands.map((b, j) => j === i ? { ...b, annualTax: Number(v) || 0 } : b));
  const editLstLabel = (i: number, v: string) =>
    setLst(draft!.lstBands.map((b, j) => j === i ? { ...b, label: v } : b));
  const addLst = () => {
    const b = draft!.lstBands;
    const lastBounded = b.length >= 2 ? (b[b.length - 2].maxAnnualIncome ?? 0) : 0;
    const inserted = { id: genId(), label: 'New band', minAnnualIncome: 0, maxAnnualIncome: lastBounded + 1_000_000, annualTax: 0 };
    setLst([...b.slice(0, b.length - 1), inserted, b[b.length - 1]]);
  };
  const removeLst = (i: number) => setLst(draft!.lstBands.filter((_, j) => j !== i));

  const handleReset = () => { dirtyGuard(); setDraft(getDefaultTaxConfig()); };

  const handleSave = async () => {
    if (!draft || !canEdit) return;
    setSaving(true); setError(null); setSavedMsg(null);
    try {
      await saveTaxConfig(draft, userId || 'unknown');
      setSavedMsg('Saved. Recalculate any draft batches to apply the new schedule.');
      setDraft(await getActiveTaxConfig(true));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save tax schedule.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !draft) {
    return <div className="py-12 text-center text-sm text-muted-foreground">Loading tax schedules…</div>;
  }

  return (
    <div className="space-y-6">
      {/* Header / status */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Badge variant={draft.source === 'custom' ? 'default' : 'secondary'}>
            {draft.source === 'custom' ? 'Custom schedule' : 'Statutory default'}
          </Badge>
          {draft.updatedByName && (
            <span className="text-xs text-muted-foreground">last edited by {draft.updatedByName}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleReset} disabled={!canEdit || saving}>
            <RotateCcw className="h-4 w-4 mr-1" /> Reset to statutory
          </Button>
          <Button size="sm" onClick={handleSave} disabled={!canEdit || saving || !validation.valid}>
            <Save className="h-4 w-4 mr-1" /> {saving ? 'Saving…' : 'Save schedule'}
          </Button>
        </div>
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <Lock className="h-4 w-4" /> Read-only — Finance or Admin access is required to edit tax schedules.
        </div>
      )}
      {!validation.valid && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <div className="font-medium mb-1">Fix before saving:</div>
          <ul className="list-disc pl-5 space-y-0.5">
            {validation.errors.map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        </div>
      )}
      {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 whitespace-pre-wrap">{error}</div>}
      {savedMsg && <div className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">{savedMsg}</div>}

      {/* PAYE */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Percent className="h-4 w-4 text-amber-600" /> PAYE bands (monthly taxable income)</CardTitle>
          <CardDescription>Progressive tax on monthly taxable income. Lower bounds flow from the band above.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Band</TableHead>
                <TableHead>From</TableHead>
                <TableHead>To (upper bound)</TableHead>
                <TableHead>Rate %</TableHead>
                {canEdit && <TableHead className="w-10" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {draft.payeBands.map((b, i) => {
                const isLast = i === draft.payeBands.length - 1;
                return (
                  <TableRow key={b.id}>
                    <TableCell>
                      {canEdit ? <Input value={b.label} onChange={e => editPayeLabel(i, e.target.value)} className="h-8 w-40" />
                        : <span className="text-sm">{b.label}</span>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{ugx(b.minAmount)}</TableCell>
                    <TableCell>
                      {isLast ? <span className="text-sm text-muted-foreground">and above</span>
                        : canEdit ? <Input type="number" value={b.maxAmount ?? ''} onChange={e => editPayeMax(i, e.target.value)} className="h-8 w-36" />
                        : <span className="text-sm">{upperLabel(b.maxAmount)}</span>}
                    </TableCell>
                    <TableCell>
                      {canEdit ? <Input type="number" value={Math.round(b.rate * 10000) / 100} onChange={e => editPayeRate(i, e.target.value)} className="h-8 w-24" />
                        : <span className="text-sm">{(b.rate * 100).toFixed(0)}%</span>}
                    </TableCell>
                    {canEdit && (
                      <TableCell>
                        {!isLast && draft.payeBands.length > 1 && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => removePaye(i)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {canEdit && (
            <Button variant="outline" size="sm" className="mt-3" onClick={addPaye}><Plus className="h-4 w-4 mr-1" /> Add band</Button>
          )}
        </CardContent>
      </Card>

      {/* LST */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Landmark className="h-4 w-4 text-purple-600" /> LST bands (annual income)</CardTitle>
          <CardDescription>
            Annual Local Service Tax by annual income, spread evenly over{' '}
            {canEdit ? (
              <Input
                type="number" value={draft.lstInstallmentsPerYear}
                onChange={e => { dirtyGuard(); setDraft(d => d && { ...d, source: 'custom', lstInstallmentsPerYear: Math.max(1, Math.min(12, Number(e.target.value) || 12)) }); }}
                className="h-7 w-16 inline-block mx-1"
              />
            ) : <strong>{draft.lstInstallmentsPerYear}</strong>} installments / year.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Band</TableHead>
                <TableHead>From (annual)</TableHead>
                <TableHead>To (annual)</TableHead>
                <TableHead>Annual tax</TableHead>
                {canEdit && <TableHead className="w-10" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {draft.lstBands.map((b, i) => {
                const isLast = i === draft.lstBands.length - 1;
                return (
                  <TableRow key={b.id}>
                    <TableCell>
                      {canEdit ? <Input value={b.label} onChange={e => editLstLabel(i, e.target.value)} className="h-8 w-40" />
                        : <span className="text-sm">{b.label}</span>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{ugx(b.minAnnualIncome)}</TableCell>
                    <TableCell>
                      {isLast ? <span className="text-sm text-muted-foreground">and above</span>
                        : canEdit ? <Input type="number" value={b.maxAnnualIncome ?? ''} onChange={e => editLstMax(i, e.target.value)} className="h-8 w-40" />
                        : <span className="text-sm">{upperLabel(b.maxAnnualIncome)}</span>}
                    </TableCell>
                    <TableCell>
                      {canEdit ? <Input type="number" value={b.annualTax} onChange={e => editLstTax(i, e.target.value)} className="h-8 w-32" />
                        : <span className="text-sm">{ugx(b.annualTax)}</span>}
                    </TableCell>
                    {canEdit && (
                      <TableCell>
                        {!isLast && draft.lstBands.length > 1 && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => removeLst(i)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {canEdit && (
            <Button variant="outline" size="sm" className="mt-3" onClick={addLst}><Plus className="h-4 w-4 mr-1" /> Add band</Button>
          )}
        </CardContent>
      </Card>

      {/* Live preview */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Info className="h-4 w-4 text-blue-600" /> Preview</CardTitle>
          <CardDescription>See what the current (unsaved) schedule deducts for a sample monthly gross.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Monthly gross</span>
            <Input type="number" value={previewGross} onChange={e => setPreviewGross(Number(e.target.value) || 0)} className="h-8 w-40" />
          </div>
          {preview && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">PAYE (monthly)</div>
                <div className="text-lg font-semibold">{ugx(preview.paye.netPAYE)}</div>
                <div className="text-xs text-muted-foreground">eff. {(preview.paye.effectiveRate * 100).toFixed(1)}%</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">LST (monthly)</div>
                <div className="text-lg font-semibold">{ugx(preview.lst.monthlyLST)}</div>
                <div className="text-xs text-muted-foreground">{preview.lst.bandLabel} · {ugx(preview.lst.annualLST)}/yr</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">PAYE + LST</div>
                <div className="text-lg font-semibold">{ugx(preview.paye.netPAYE + preview.lst.monthlyLST)}</div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
