/**
 * What a record page shows before it has a record: a skeleton in the page's
 * own shape while it loads, and a plain statement with a way back when the
 * record is missing or could not be read. "Not found" and "could not load"
 * are different sentences: a failed read must never claim the record is gone.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RefreshCw, SearchX } from 'lucide-react';
import { Skeleton } from '@/core/components/ui/skeleton';
import { EmptyState } from '@/shared/components/data-display/EmptyState';

export function RecordLoading({ label = 'Loading record' }: { label?: string }) {
  return (
    <div className="space-y-5" role="status" aria-label={label} data-testid="record-loading">
      <div className="flex items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-xl" />
        <div className="space-y-2">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-3.5 w-72 max-w-[70vw]" />
        </div>
      </div>
      <Skeleton className="h-16 w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function RecordUnavailable({
  kind,
  noun,
  detail,
  back,
  onRetry,
  action,
}: {
  /** `missing`: there is no such record. `error`: the read failed. */
  kind: 'missing' | 'error';
  /** "employee", "talent profile", "deal". */
  noun: string;
  detail?: string;
  back: { to: string; label: string };
  onRetry?: () => void;
  action?: ReactNode;
}) {
  const missing = kind === 'missing';
  return (
    <div className="rounded-xl border bg-card" role={missing ? undefined : 'alert'} data-testid={`record-${kind}`}>
      <EmptyState
        icon={missing ? <SearchX className="h-6 w-6" /> : <AlertTriangle className="h-6 w-6" />}
        title={missing ? `This ${noun} does not exist` : `This ${noun} could not be loaded`}
        message={
          detail ??
          (missing
            ? 'It may have been removed, or the link may be wrong.'
            : 'You may not have access to it, or the connection dropped.')
        }
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link to={back.to} className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm">
              <ArrowLeft className="h-3.5 w-3.5" /> {back.label}
            </Link>
            {!missing && onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Try again
              </button>
            )}
            {action}
          </div>
        }
      />
    </div>
  );
}
