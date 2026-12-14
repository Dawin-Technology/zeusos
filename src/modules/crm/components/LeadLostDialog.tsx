/**
 * "Mark lost": the reason is required (the funnel report reads it), picked
 * from the usual ones or written out. Replaces a browser prompt().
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
import { LEAD_LOST_REASONS } from '../constants/lead.constants';

export function LeadLostDialog({
  open,
  leadName,
  onClose,
  onConfirm,
}: {
  open: boolean;
  leadName: string;
  onClose: () => void;
  /** Resolves when the deal is marked lost; rejects with a sentence to show. */
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reason = [picked, note.trim()].filter(Boolean).join(': ');

  async function submit() {
    if (!reason) {
      setError('Pick a reason or write one.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason);
      onClose();
    } catch (err) {
      setError(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent data-testid="lead-lost-dialog">
        <DialogHeader kind="warn">
          <DialogTitle>Mark {leadName} as lost</DialogTitle>
          <DialogDescription>
            Say why. The reason stays on the deal and feeds the funnel report. A lost deal can be reopened later.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Reason">
            {LEAD_LOST_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={picked === r}
                onClick={() => setPicked(picked === r ? null : r)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  picked === r ? 'border-transparent bg-primary text-primary-foreground' : 'bg-background hover:bg-muted/40'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder={picked ? 'Anything to add (optional)' : 'What happened?'}
            aria-label="Reason detail"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            data-testid="lead-lost-note"
          />
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        </div>
        <DialogFooter>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-md border px-3 py-1.5 text-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="rounded-md px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
            style={{ backgroundColor: 'var(--rag-red)' }}
            data-testid="lead-lost-confirm"
          >
            {busy ? 'Saving…' : 'Mark lost'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
