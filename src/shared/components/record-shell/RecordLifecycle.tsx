/**
 * The lifecycle bar: one cell per stage of a record's flow, the ones behind
 * the current stage done, the current one accented. A record that has left
 * the flow (lost, cancelled) gets a TERMINAL extra cell: drawing an off-flow
 * status as "position 0" would show a lost deal as a fresh prospect.
 */
import { cn } from '@/shared/lib/utils';

export interface LifecycleStep {
  id: string;
  label: string;
  hint?: string;
}

export interface RecordLifecycleProps {
  steps: LifecycleStep[];
  /** Index of the stage in progress; steps before it are done. `steps.length` means all done. */
  currentIndex: number;
  /** The record left the flow: this cell is appended and nothing is current. */
  offRamp?: { label: string; hint?: string; reachedIndex?: number } | null;
  label?: string;
}

export function RecordLifecycle({ steps, currentIndex, offRamp, label = 'Stage' }: RecordLifecycleProps) {
  const reached = offRamp ? (offRamp.reachedIndex ?? 0) : currentIndex;
  return (
    <ol className="flex gap-1" aria-label={label} data-testid="record-lifecycle">
      {steps.map((step, i) => {
        const state = offRamp ? (i <= reached ? 'done' : 'todo') : i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'todo';
        return (
          <li
            key={step.id}
            className="min-w-0 flex-1"
            title={step.hint ?? step.label}
            data-state={state}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span
              className="block h-1.5 rounded-full"
              style={{
                backgroundColor:
                  state === 'done' ? 'var(--rag-green)' : state === 'current' ? 'var(--primary)' : 'var(--bg-sunken)',
                opacity: offRamp && state === 'done' ? 0.45 : 1,
              }}
            />
            <span
              className={cn(
                'mt-1 block truncate text-[11px]',
                state === 'current' ? 'font-semibold text-foreground' : 'text-muted-foreground',
              )}
            >
              {step.label}
            </span>
          </li>
        );
      })}
      {offRamp && (
        <li className="min-w-0 flex-1" title={offRamp.hint ?? offRamp.label} data-state="off">
          <span className="block h-1.5 rounded-full" style={{ backgroundColor: 'var(--rag-red)' }} />
          <span className="mt-1 block truncate text-[11px] font-semibold" style={{ color: 'var(--rag-red)' }}>
            {offRamp.label}
          </span>
        </li>
      )}
    </ol>
  );
}

export default RecordLifecycle;
