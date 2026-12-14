/**
 * What moves a record forward next. A page derives the actions from the
 * record (pure, tested) and this draws them: the first is "Do next" with the
 * panel's one filled button; the rest are quieter rows. With nothing to do
 * the panel says so, so an empty panel is never mistaken for a broken one.
 */
import { CheckCircle2, Flag, Loader2, type LucideIcon } from 'lucide-react';

export type NextActionSeverity = 'high' | 'med' | 'low';

export interface NextAction {
  id: string;
  /** What to do, as an instruction: "Set the next step". */
  verb: string;
  /** Why, in one line. */
  why: string;
  /** The button label. */
  cta: string;
  icon?: LucideIcon;
  sev: NextActionSeverity;
}

export function NextActionsPanel<A extends NextAction>({
  kicker,
  actions,
  onRun,
  busyId,
  clearTitle = 'Nothing is holding this up',
  clearNote,
  ratio,
}: {
  /** The record's health in two or three words: "Healthy", "Needs attention". */
  kicker: string;
  actions: A[];
  onRun: (action: A) => void;
  busyId?: string | null;
  clearTitle?: string;
  clearNote?: string;
  /** "3/5 ready": how much of a checklist is met. */
  ratio?: { done: number; total: number; label: string } | null;
}) {
  const clear = actions.length === 0;
  const urgent = actions.some((a) => a.sev === 'high');
  const edge = clear ? 'var(--rag-green)' : urgent ? 'var(--rag-red)' : 'var(--rag-amber)';
  return (
    <section
      className="rounded-xl border bg-card"
      style={{ borderLeft: `3px solid ${edge}` }}
      data-testid="next-actions"
      data-clear={clear || undefined}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide" style={{ color: edge }}>
            {kicker}
          </p>
          <h3 className="text-sm font-semibold">
            {clear ? clearTitle : `${actions.length} thing${actions.length === 1 ? '' : 's'} to move it forward`}
          </h3>
        </div>
        {ratio && ratio.total > 0 && (
          <p className="shrink-0 text-right text-xs text-muted-foreground" data-testid="next-ratio">
            <span className="text-base font-semibold text-foreground">{ratio.done}</span>/{ratio.total}
            <br />
            {ratio.label}
          </p>
        )}
      </div>

      {clear ? (
        <p className="flex items-center gap-2 px-4 py-3.5 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--rag-green)' }} />
          {clearNote ?? 'Nothing needs doing right now.'}
        </p>
      ) : (
        <ul className="divide-y px-4 pb-1 pt-2">
          {actions.map((action, i) => {
            const Icon = action.icon ?? Flag;
            const busy = busyId === action.id;
            return (
              <li key={action.id} className="flex items-start gap-3 py-2.5" data-action={action.id}>
                <span
                  className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md"
                  style={{
                    backgroundColor: action.sev === 'high' ? 'var(--rag-red-soft)' : 'var(--bg-sunken)',
                    color: action.sev === 'high' ? 'var(--rag-red)' : 'var(--fg-secondary)',
                  }}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {action.verb}
                    {i === 0 && (
                      <span
                        className="ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                        style={{ backgroundColor: 'var(--bg-sunken)', color: 'var(--fg-secondary)' }}
                      >
                        Do next
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">{action.why}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onRun(action)}
                  disabled={busy}
                  className={
                    i === 0
                      ? 'inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60'
                      : 'inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium disabled:opacity-60'
                  }
                >
                  {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                  {action.cta}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default NextActionsPanel;
