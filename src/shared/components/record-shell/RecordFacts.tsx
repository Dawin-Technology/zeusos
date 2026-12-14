/**
 * The facts strip under a record header: four to six figures a person reads
 * before anything else. Two across on a phone, all in a row on a desktop.
 */
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export interface RecordFact {
  label: string;
  value: ReactNode;
  /** A second, quieter line. */
  hint?: ReactNode;
  tone?: 'green' | 'amber' | 'red';
}

const TONE: Record<NonNullable<RecordFact['tone']>, string> = {
  green: 'var(--rag-green)',
  amber: 'var(--rag-amber)',
  red: 'var(--rag-red)',
};

export function RecordFacts({ facts, className }: { facts: RecordFact[]; className?: string }) {
  if (facts.length === 0) return null;
  return (
    <dl
      className={cn('flex flex-wrap gap-px overflow-hidden rounded-xl border', className)}
      style={{ backgroundColor: 'var(--border-default)' }}
      data-testid="record-facts"
      data-count={facts.length}
    >
      {facts.map((fact) => (
        <div key={fact.label} className="min-w-0 flex-1 basis-[45%] bg-card px-4 py-3 sm:basis-[30%] lg:basis-0">
          <dt className="truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{fact.label}</dt>
          <dd
            className="mt-0.5 truncate text-[15px] font-semibold"
            style={fact.tone ? { color: TONE[fact.tone] } : undefined}
          >
            {fact.value}
          </dd>
          {fact.hint && <dd className="truncate text-xs text-muted-foreground">{fact.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

export default RecordFacts;
