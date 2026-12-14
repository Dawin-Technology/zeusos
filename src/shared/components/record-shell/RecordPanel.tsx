/**
 * A titled card on a record page, and the key/value row that fills most of
 * them. `RecordKv` keeps the key on the left and lets a long value wrap on
 * the right; an empty value reads as a dash, never as blank space.
 */
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export function RecordPanel({
  title,
  description,
  action,
  children,
  className,
  tone,
  testId,
}: {
  title?: string;
  description?: ReactNode;
  /** Top-right of the head: one small button or link. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** A coloured left edge: something here needs attention. */
  tone?: 'amber' | 'red' | 'green';
  testId?: string;
}) {
  return (
    <section
      className={cn('rounded-xl border bg-card', className)}
      style={tone ? { borderLeft: `3px solid var(--rag-${tone})` } : undefined}
      data-testid={testId}
    >
      {(title || action) && (
        <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-semibold">{title}</h3>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="shrink-0 text-xs">{action}</div>}
        </div>
      )}
      <div className="px-4 py-3.5">{children}</div>
    </section>
  );
}

export function RecordKv({
  k,
  children,
  tone,
}: {
  k: string;
  children?: ReactNode;
  tone?: 'green' | 'amber' | 'red';
}) {
  const empty = children === null || children === undefined || children === '' || children === false;
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{k}</dt>
      <dd
        className="min-w-0 break-words text-right font-medium"
        style={tone ? { color: `var(--rag-${tone})` } : undefined}
      >
        {empty ? '—' : children}
      </dd>
    </div>
  );
}

/** A `<dl>` of RecordKv rows with hairlines between them. */
export function RecordKvList({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('divide-y', className)}>{children}</dl>;
}
