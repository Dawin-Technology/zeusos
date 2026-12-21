/**
 * /clients/new — minimal create form.
 *
 * `?fromLead=<leadId>` (the "Create client" button on a won deal) carries the
 * deal's name and currency in, and links the deal to the client it became.
 */

import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/core/hooks/useAuth';
import { pushToast } from '@/shared/components/feedback';
import { getLead, linkLeadToClient } from '@/modules/crm/services/lead.service';
import type { Lead } from '@/modules/crm/types/lead.types';
import { upsertClientFn } from '@/modules/contracts/services/firebase';
import type { Client } from '@/modules/contracts/types/client.types';
import type { SubsidiaryId } from '@/core/settings/types';
import { useCurrentDawinUser } from '@/core/settings';
import { resolveCommercialScope } from '@/core/settings/org-kind';

const CURRENCIES: Client['billingCurrency'][] = ['UGX', 'USD', 'KES', 'EUR', 'GBP'];

// ADR-2026-05-25 §2.Q2 — explicit home-brand picker on the create form.
// Pass undefined ("auto") to let the backend default from the caller's
// `homeOrgId`; otherwise pin a specific brand at create time. Useful
// when a parent-org AM is creating a client on a brand's behalf.
const BRAND_OPTIONS: { value: SubsidiaryId | ''; label: string }[] = [
  { value: '',                  label: 'Auto (use my home org)' },
  { value: 'zeus-group',        label: 'Zeus Group (parent-owned)' },
  { value: 'zeus-the-agency',   label: 'Zeus The Agency' },
  { value: 'zeus-digital',      label: 'Zeus Digital' },
  { value: 'labyrinth',         label: 'Labyrinth' },
  { value: 'odd-gorilla',       label: 'Odd Gorilla' },
  { value: 'house-of-zeus',     label: 'House of Zeus' },
];

export default function ClientCreatePage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [currency, setCurrency] = useState<Client['billingCurrency']>('USD');
  const [sector, setSector] = useState('');
  const [primaryBrandId, setPrimaryBrandId] = useState<SubsidiaryId | ''>('');
  const [busy, setBusy] = useState(false);

  const { user } = useAuth();
  const { dawinUser } = useCurrentDawinUser();
  // A brand's own AD creates for their brand only (TECH-DEL-2026-0058); the
  // server pins primaryBrandId to their home brand whatever is sent.
  const scope = resolveCommercialScope(user?.email, dawinUser as Parameters<typeof resolveCommercialScope>[1]);
  const lockedBrandId = scope.kind === 'brand' ? scope.brandId : null;
  const lockedBrandLabel = lockedBrandId
    ? BRAND_OPTIONS.find((b) => b.value === lockedBrandId)?.label ?? lockedBrandId
    : null;
  const [searchParams] = useSearchParams();
  const fromLeadId = searchParams.get('fromLead');
  const [fromLead, setFromLead] = useState<Lead | null>(null);

  useEffect(() => {
    if (!fromLeadId) return;
    let live = true;
    getLead(fromLeadId)
      .then((lead) => {
        if (!live || !lead) return;
        setFromLead(lead);
        // Only fill what the person has not typed yet.
        setName((current) => current || lead.name);
        setCurrency(lead.currency);
      })
      .catch(() => {
        // The deal could not be read: the form still works, unlinked.
      });
    return () => {
      live = false;
    };
  }, [fromLeadId]);

  const handleCreate = async () => {
    if (!name.trim()) return alert('Name required');
    setBusy(true);
    try {
      const { data } = await upsertClientFn({
        name: name.trim(),
        code: code.trim() || undefined,
        billingCurrency: currency,
        sector: sector.trim() || undefined,
        status: 'PROSPECT',
        // Empty string means "auto / let backend default from caller's homeOrgId".
        primaryBrandId: lockedBrandId ? undefined : primaryBrandId || undefined,
      });
      if (fromLead && fromLead.stage === 'WON' && !fromLead.convertedClientId) {
        try {
          await linkLeadToClient(fromLead.id, data.id, user?.uid ?? '');
        } catch {
          // The client exists; only the link back to the deal failed.
          pushToast('Client created, but the deal could not be linked to it. Open the deal and try again.', { tone: 'error' });
        }
      }
      navigate(`/clients/${data.id}`);
    } catch (err) {
      alert(`Create failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <Link to="/clients" className="text-xs text-muted-foreground">← Clients</Link>
      <h1 className="text-xl font-semibold">New client</h1>
      {fromLead && (
        <p className="rounded border px-3 py-2 text-sm text-muted-foreground" data-testid="client-from-lead">
          From the won deal <Link to={`/crm/${fromLead.id}`} className="font-medium text-foreground underline">{fromLead.name}</Link>.
          The deal will link to this client.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 text-sm">
        <label className="col-span-2 block">
          <span className="block text-xs text-muted-foreground">Name *</span>
          <input value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full rounded border px-2 py-1" autoFocus />
        </label>
        <label className="block">
          <span className="block text-xs text-muted-foreground">Code</span>
          <input value={code} onChange={e => setCode(e.target.value)} placeholder="e.g. DIAGEO" className="mt-1 w-full rounded border px-2 py-1" />
        </label>
        <label className="block">
          <span className="block text-xs text-muted-foreground">Billing currency *</span>
          <select value={currency} onChange={e => setCurrency(e.target.value as Client['billingCurrency'])} className="mt-1 w-full rounded border px-2 py-1">
            {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="col-span-2 block">
          <span className="block text-xs text-muted-foreground">Sector</span>
          <input value={sector} onChange={e => setSector(e.target.value)} placeholder="e.g. FMCG, Telecom" className="mt-1 w-full rounded border px-2 py-1" />
        </label>
        {lockedBrandLabel ? (
          <div className="col-span-2 block" data-testid="client-primary-brand-locked">
            <span className="block text-xs text-muted-foreground">Home brand (commercial owner)</span>
            <span className="mt-1 block text-sm">{lockedBrandLabel}</span>
          </div>
        ) : (
          <label className="col-span-2 block">
            <span className="block text-xs text-muted-foreground">
              Home brand (commercial owner)
              <span className="ml-1 font-normal text-[10px] text-[var(--fg-tertiary)]">
                ADR §2.Q2 — primaryBrandId
              </span>
            </span>
            <select
              data-testid="client-primary-brand-input"
              value={primaryBrandId}
              onChange={e => setPrimaryBrandId(e.target.value as SubsidiaryId | '')}
              className="mt-1 w-full rounded border px-2 py-1"
            >
              {BRAND_OPTIONS.map(b => <option key={b.value || 'auto'} value={b.value}>{b.label}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="flex gap-2">
        <button onClick={handleCreate} disabled={busy} className="rounded bg-[var(--rag-blue)] px-3 py-1.5 text-sm font-medium text-white hover:bg-[var(--rag-blue)] disabled:opacity-50">
          {busy ? 'Creating…' : 'Create'}
        </button>
        <Link to="/clients" className="rounded border px-3 py-1.5 text-sm hover:bg-[var(--bg-sunken)]">Cancel</Link>
      </div>
    </div>
  );
}
