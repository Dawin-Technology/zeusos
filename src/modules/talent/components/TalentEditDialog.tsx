/**
 * Edit the core of a roster entry: who they are, where they sit, what they
 * do and what a day costs. Bank details are not here: only an admin may
 * write them, and this page does not show them.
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
import type { TalentProfile, TalentStatus } from '../types/talent-profile.types';
import {
  TALENT_BRAND_OPTIONS,
  TALENT_CURRENCIES,
  TALENT_STATUSES,
  TALENT_STATUS_LABELS,
} from '../constants/talent.constants';

export type TalentPatch = Partial<
  Pick<TalentProfile, 'name' | 'email' | 'status' | 'subsidiaryOrgId' | 'roles' | 'dailyRateMinor' | 'currency' | 'notes' | 'ndaStorageRef'>
>;

const field = 'mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm';
const caption = 'block text-xs font-medium text-muted-foreground';

export function TalentEditDialog({
  open,
  profile,
  onClose,
  onSave,
}: {
  open: boolean;
  profile: TalentProfile;
  onClose: () => void;
  /** Resolves when saved; rejects with a sentence to show. */
  onSave: (patch: TalentPatch) => Promise<void>;
}) {
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email ?? '');
  const [status, setStatus] = useState<TalentStatus>(profile.status);
  const [brand, setBrand] = useState(profile.subsidiaryOrgId ?? '');
  const [roles, setRoles] = useState((profile.roles ?? []).join(', '));
  const [rate, setRate] = useState(typeof profile.dailyRateMinor === 'number' ? String(profile.dailyRateMinor / 100) : '');
  const [currency, setCurrency] = useState(profile.currency ?? 'UGX');
  const [nda, setNda] = useState(profile.ndaStorageRef ?? '');
  const [notes, setNotes] = useState(profile.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('A name is required.');
      return;
    }
    const rateNumber = rate.trim() === '' ? null : Number(rate);
    if (rateNumber !== null && (!Number.isFinite(rateNumber) || rateNumber < 0)) {
      setError('The daily rate must be a number, zero or more.');
      return;
    }
    if (nda.trim() && !/^https:\/\//i.test(nda.trim())) {
      setError('The NDA link must start with https://');
      return;
    }
    // Only what changed is written, so an untouched field keeps its stored shape.
    const patch: TalentPatch = {};
    if (name.trim() !== profile.name) patch.name = name.trim();
    if (email.trim() !== (profile.email ?? '')) patch.email = email.trim();
    if (status !== profile.status) patch.status = status;
    if (brand !== (profile.subsidiaryOrgId ?? '')) patch.subsidiaryOrgId = brand;
    const roleList = roles.split(',').map((r) => r.trim()).filter(Boolean);
    if (roleList.join('|') !== (profile.roles ?? []).join('|')) patch.roles = roleList;
    const rateMinor = rateNumber === null ? undefined : Math.round(rateNumber * 100);
    if (rateMinor !== undefined && rateMinor !== profile.dailyRateMinor) patch.dailyRateMinor = rateMinor;
    if (currency !== (profile.currency ?? 'UGX') || (rateMinor !== undefined && !profile.currency)) patch.currency = currency;
    if (nda.trim() !== (profile.ndaStorageRef ?? '')) patch.ndaStorageRef = nda.trim();
    if (notes.trim() !== (profile.notes ?? '')) patch.notes = notes.trim();

    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="talent-edit-dialog">
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>Rate cards, social handles and measurements are set when the profile is created.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={caption}>Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={field} data-testid="talent-edit-name" />
            </label>
            <label className="block">
              <span className={caption}>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
            </label>
            <label className="block">
              <span className={caption}>Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value as TalentStatus)} className={field} data-testid="talent-edit-status">
                {TALENT_STATUSES.map((s) => (
                  <option key={s} value={s}>{TALENT_STATUS_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={caption}>Brand</span>
              <select value={brand} onChange={(e) => setBrand(e.target.value)} className={field}>
                <option value="">No brand</option>
                {TALENT_BRAND_OPTIONS.map((b) => (
                  <option key={b.id} value={b.id}>{b.label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={caption}>Daily rate</span>
              <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="350000" className={field} />
            </label>
            <label className="block">
              <span className={caption}>Currency</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={field}>
                {TALENT_CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className={caption}>Roles, separated by commas</span>
            <input value={roles} onChange={(e) => setRoles(e.target.value)} placeholder="Director of photography, Editor" className={field} />
          </label>
          <label className="block">
            <span className={caption}>Signed NDA (https link)</span>
            <input value={nda} onChange={(e) => setNda(e.target.value)} placeholder="https://…" className={field} />
          </label>
          <label className="block">
            <span className={caption}>Notes</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={field} />
          </label>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <button type="button" onClick={onClose} disabled={busy} className="rounded-md border px-3 py-1.5 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-60"
              data-testid="talent-edit-save"
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
