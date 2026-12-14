/**
 * The sections of a record, as tabs whose choice lives in the URL (`?tab=`),
 * so a link opens the section it was copied from and Back returns to the one
 * before. The strip scrolls sideways on a phone instead of squeezing.
 */
import { useCallback, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';

export interface RecordTab<Id extends string = string> {
  id: Id;
  label: string;
  icon?: LucideIcon;
  /** A count beside the label; hidden when undefined. */
  count?: number;
}

/** The tab named by `?tab=`, when it is one of `tabs`; otherwise the first. */
export function resolveRecordTab<Id extends string>(tabs: ReadonlyArray<RecordTab<Id>>, param: string | null): Id {
  const hit = tabs.find((t) => t.id === param);
  return (hit ?? tabs[0])!.id;
}

/** The current tab and a setter that rewrites `?tab=` (the first tab clears it). */
export function useRecordTab<Id extends string>(
  tabs: ReadonlyArray<RecordTab<Id>>,
  param = 'tab',
): [Id, (id: Id) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const current = useMemo(() => resolveRecordTab(tabs, searchParams.get(param)), [tabs, searchParams, param]);
  const firstId = tabs[0]?.id;
  const setTab = useCallback(
    (id: Id) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (id === firstId) next.delete(param);
          else next.set(param, id);
          return next;
        },
        { replace: false },
      );
    },
    [setSearchParams, firstId, param],
  );
  return [current, setTab];
}

export function RecordTabs<Id extends string>({
  tabs,
  current,
  onChange,
  label = 'Sections',
  idPrefix = 'record',
}: {
  tabs: ReadonlyArray<RecordTab<Id>>;
  current: Id;
  onChange: (id: Id) => void;
  label?: string;
  idPrefix?: string;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.id === current);
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    const target = tabs[next]!;
    onChange(target.id);
    refs.current[target.id]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="-mx-1 flex gap-1 overflow-x-auto border-b px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      data-testid="record-tabs"
    >
      {tabs.map((tab) => {
        const on = tab.id === current;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.id}`}
            aria-selected={on}
            aria-controls={`${idPrefix}-panel-${tab.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cn(
              '-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              on
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            {tab.label}
            {typeof tab.count === 'number' && (
              <span
                className="rounded-full px-1.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--bg-sunken)', color: 'var(--fg-secondary)' }}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The body of one tab. Only the current tab's body is mounted. */
export function RecordTabPanel<Id extends string>({
  id,
  current,
  idPrefix = 'record',
  children,
  className,
}: {
  id: Id;
  current: Id;
  idPrefix?: string;
  children: ReactNode;
  className?: string;
}) {
  if (id !== current) return null;
  return (
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${id}`}
      aria-labelledby={`${idPrefix}-tab-${id}`}
      className={cn('space-y-4', className)}
    >
      {children}
    </div>
  );
}
