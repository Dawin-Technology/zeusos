/**
 * Edit the facts of a deal: who it is, who we talk to, what it is worth,
 * whose it is. Stage, close date and the client link are not here: they move
 * through their own actions.
 */
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { EmployeePicker } from '@/shared/people';
import type { Lead, LeadSource } from '../types/lead.types';
import type { LeadPatch } from '../services/lead.service';
import { LEAD_CURRENCIES, LEAD_SOURCES, LEAD_SOURCE_LABELS } from '../constants/lead.constants';

const field = 'mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm';
const caption = 'block text-xs font-medium text-muted-foreground';

export function LeadEditDialog({
  open,
  lead,
  onClose,
  onSave,
}: {
  open: boolean;
  lead: Lead;
  onClose: () => void;
  /** Resolves when saved; rejects with a sentence to show. */
  onSave: (patch: LeadPatch) => Promise<void>;
}) {
  const [name, setName] = useState(lead.name);
  const [contactName, setContactName] = useState(lead.contactName ?? '');
  const [contactEmail, setContactEmail] = useState(lead.contactEmail ?? '');
  const [contactPhone, setContactPhone] = useState(lead.contactPhone ?? '');
  const [source, setSource] = useState<LeadSource>(lead.source);
  const [currency, setCurrency] = useState<Lead['currency']>(lead.currency);
  const [value, setValue] = useState(
    typeof lead.estimatedValueMinor === 'number' ? String(lead.estimatedValueMinor / 100) : '',
  );
  const [probability, setProbability] = useState(
    typeof lead.probability === 'number' ? String(Math.round(lead.probability * 100)) : '',
  );
  const [ownerUserId, setOwnerUserId] = useState(lead.ownerUserId ?? '');
  const [tags, setTags] = useState((lead.tags ?? []).join(', '));
  const [notes, setNotes] = useState(lead.notes ?? '');
  const [lostReason, setLostReason] = useState(lead.lostReason ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('The deal needs a name.');
      return;
    }
    const valueNumber = value.trim() === '' ? undefined : Number(value);
    if (valueNumber !== undefined && (!Number.isFinite(valueNumber) || valueNumber < 0)) {
      setError('The value must be a number, zero or more.');
      return;
    }
    const pct = probability.trim() === '' ? undefined : Number(probability);
    if (pct !== undefined && (!Number.isFinite(pct) || pct < 0 || pct > 100)) {
      setError('Probability is a percentage from 0 to 100.');
      return;
    }
    const tagList = tags.split(',').map((t) => t.trim()).filter(Boolean);
    const patch: LeadPatch = {
      name: name.trim(),
      contactName: contactName.trim() || undefined,
      contactEmail: contactEmail.trim() || undefined,
      contactPhone: contactPhone.trim() || undefined,
      source,
      currency,
      estimatedValueMinor: valueNumber === undefined ? undefined : Math.round(valueNumber * 100),
      probability: pct === undefined ? undefined : pct / 100,
      ownerUserId: ownerUserId || undefined,
      tags: tagList.length > 0 ? tagList : undefined,
      notes: notes.trim() || undefined,
    };
    if (lead.stage === 'LOST') patch.lostReason = lostReason.trim() || undefined;

    setBusy(true);
    setError(null);
    try {
      await onSave(patch);
      onClose();
    } catch (err) {
      setError(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="lead-edit-dialog">
        <DialogHeader>
          <DialogTitle>Edit deal</DialogTitle>
          <DialogDescription>Stage and outcome are changed from the page, not here.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className={caption}>Deal or company name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={field} data-testid="lead-edit-name" />
          </label>

          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-1 text-xs font-semibold">Contact</legend>
            <label className="block sm:col-span-2">
              <span className={caption}>Name</span>
              <input value={contactName} onChange={(e) => setContactName(e.target.value)} className={field} />
            </label>
            <label className="block">
              <span className={caption}>Email</span>
              <input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className={field} />
            </label>
            <label className="block">
              <span className={caption}>Phone</span>
              <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className={field} />
            </label>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className={caption}>Estimated value</span>
              <input
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="25000000"
                className={field}
                data-testid="lead-edit-value"
              />
            </label>
            <label className="block">
              <span className={caption}>Currency</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value as Lead['currency'])} className={field}>
                {LEAD_CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={caption}>Probability (%)</span>
              <input
                inputMode="numeric"
                value={probability}
                onChange={(e) => setProbability(e.target.value)}
                placeholder="By stage"
                className={field}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={caption}>Source</span>
              <select value={source} onChange={(e) => setSource(e.target.value as LeadSource)} className={field}>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>{LEAD_SOURCE_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <div>
              <span className={caption}>Owner</span>
              <div className="mt-1">
                {/* The owner is stored as a uid: the deal list filters on it. */}
                <EmployeePicker
                  value={ownerUserId || null}
                  onChange={(person) => setOwnerUserId(person?.uid ?? '')}
                  placeholder="Pick the owner…"
                />
              </div>
            </div>
          </div>

          <label className="block">
            <span className={caption}>Tags, separated by commas</span>
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="FMCG, retainer" className={field} />
          </label>

          <label className="block">
            <span className={caption}>Notes</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={field} />
          </label>

          {lead.stage === 'LOST' && (
            <label className="block">
              <span className={caption}>Why it was lost</span>
              <input value={lostReason} onChange={(e) => setLostReason(e.target.value)} className={field} />
            </label>
          )}

          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

          <DialogFooter>
            <button type="button" onClick={onClose} disabled={busy} className="rounded-md border px-3 py-1.5 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-60"
              data-testid="lead-edit-save"
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
