/**
 * The frame of a record page: the work on the left, a rail of small panels on
 * the right. Below 1024px the rail drops under the work; `railFirst` lifts it
 * above instead, for a page whose rail carries the next action.
 */
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export function RecordPage({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-[1400px] space-y-5 p-4 sm:p-6', className)}>{children}</div>;
}

export function RecordColumns({
  main,
  rail,
  railFirst = false,
}: {
  main: ReactNode;
  rail: ReactNode;
  railFirst?: boolean;
}) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className={cn('min-w-0 space-y-4', railFirst && 'order-2 lg:order-1')}>{main}</div>
      <aside className={cn('min-w-0 space-y-4', railFirst && 'order-1 lg:order-2')} aria-label="Record details">
        {rail}
      </aside>
    </div>
  );
}
