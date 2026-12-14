/**
 * ActivityLogPanel — what happened on a deal, and the form that adds to it.
 *
 * Quick-action pills (Call / Email / Meeting / Note / Task) set the kind and
 * focus the summary, so a call is captured in two clicks. Stage changes the
 * service logs on its own carry a distinct chip. People are shown by name
 * (the timeline stores a uid).
 */

import { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { EnumChip } from '@/shared/components/data-display/EnumChip';
import { EmptyState } from '@/shared/components/data-display/EmptyState';
import { PersonName } from '@/shared/people';
import { formatRecordDateTime } from '@/shared/components/record-shell';
import type { LeadActivity, ActivityKind } from '../types/lead.types';
import { ACTIVITY_KIND_LABELS, ACTIVITY_KIND_TONES, LEAD_STAGE_LABELS } from '../constants/lead.constants';

const LOGGABLE_KINDS: ActivityKind[] = ['CALL', 'EMAIL', 'MEETING', 'NOTE', 'TASK'];

export interface LogActivityValues {
  kind: ActivityKind;
  summary: string;
  detail?: string;
}

interface Props {
  activities: LeadActivity[];
  /** Logs one activity; rejects with a sentence to show. */
  onLog: (values: LogActivityValues) => Promise<void>;
  /** The timeline could not be read (the form still works). */
  loadError?: string | null;
  /** Bumped by the page to put the cursor in the summary ("Log activity" from the next-actions panel). */
  focusSignal?: number;
  /** A closed deal still takes notes; this only changes the empty line. */
  readOnly?: boolean;
}

export function ActivityLogPanel({ activities, onLog, loadError, focusSignal = 0, readOnly = false }: Props) {
  const [kind, setKind] = useState<ActivityKind>('CALL');
  const [summary, setSummary] = useState('');
  const [detail, setDetail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summaryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSignal > 0) summaryRef.current?.focus();
  }, [focusSignal]);

  function handleQuickAction(next: ActivityKind) {
    setKind(next);
    setError(null);
    requestAnimationFrame(() => summaryRef.current?.focus());
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim()) {
      setError('Say what happened in a line.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onLog({ kind, summary: summary.trim(), detail: detail.trim() || undefined });
      setSummary('');
      setDetail('');
    } catch (err) {
      setError(String((err as Error).message));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {!readOnly && (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border bg-card p-4" data-testid="log-activity-form">
          <div className="flex flex-wrap gap-2" data-testid="activity-quick-actions">
            {LOGGABLE_KINDS.map((k) => {
              const isActive = k === kind;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => handleQuickAction(k)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    isActive ? 'border-transparent bg-primary text-primary-foreground' : 'bg-background hover:bg-muted/40'
                  }`}
                  data-testid={`quick-${k.toLowerCase()}`}
                  data-kind={k}
                  aria-pressed={isActive}
                >
                  {ACTIVITY_KIND_LABELS[k]}
                </button>
              );
            })}
          </div>
          <input
            ref={summaryRef}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={`What happened? e.g. "Discovery call with Jane, 30 min"`}
            aria-label="Activity summary"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            data-testid="activity-summary"
          />
          <textarea
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            rows={2}
            placeholder="Details (optional)"
            aria-label="Activity details"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
          />
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-60"
              data-testid="activity-submit"
            >
              {submitting ? 'Logging…' : `Log ${ACTIVITY_KIND_LABELS[kind].toLowerCase()}`}
            </button>
          </div>
        </form>
      )}

      {loadError && (
        <p className="rounded-md border px-3 py-2 text-sm text-destructive" role="alert">
          The timeline could not be loaded: {loadError}
        </p>
      )}

      {!loadError && activities.length === 0 && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            size="compact"
            icon={<MessageSquarePlus className="h-5 w-5" />}
            title="Nothing logged yet"
            message={readOnly ? 'No calls, emails or meetings were recorded on this deal.' : 'Log the first call, email or meeting above.'}
          />
        </div>
      )}

      {activities.length > 0 && (
        <ol className="space-y-2" data-testid="activity-timeline">
          {activities.map((a) => (
            <li key={a.id} className="rounded-xl border bg-card p-3" data-activity-id={a.id}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <EnumChip value={a.kind} labels={ACTIVITY_KIND_LABELS} tones={ACTIVITY_KIND_TONES} hideDot />
                  <span className="min-w-0 break-words text-sm font-medium">
                    {a.kind === 'STAGE_CHANGE' && a.stageFrom && a.stageTo
                      ? `${LEAD_STAGE_LABELS[a.stageFrom] ?? a.stageFrom} → ${LEAD_STAGE_LABELS[a.stageTo] ?? a.stageTo}`
                      : a.summary}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground">{formatRecordDateTime(a.performedAt, '')}</span>
              </div>
              {a.detail && <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{a.detail}</p>}
              <div className="mt-1.5 text-xs text-muted-foreground">
                <PersonName id={a.performedBy} fallback="A former user" />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
