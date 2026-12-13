/**
 * MegaMenu
 *
 * A navigation panel of columns (a heading and its links) that opens under a
 * trigger. Hand-ported from DawinOS. It replaces rows of pills too long for
 * the canvas: the Corporate row under the top bar, and any module tab whose
 * pages are too many for one strip (`TabNavItem.menu`).
 *
 * - Opens on click, and on hover-intent for a mouse (never for touch/pen,
 *   where a tap would both open the panel and follow the link).
 * - Closes on Esc, an outside click, and ANY route change — a panel left open
 *   over the page the person just chose reads as the click not having worked.
 * - Arrow keys move between links; the link for the current page carries
 *   `aria-current="page"`.
 * - The panel is portaled (Radix Popover), so it is never clipped by a
 *   scrolling tab strip. Widths are px: the root font is 14px, so Tailwind rem
 *   widths would render at 14/16 of their nominal size.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Link, useLocation } from 'react-router-dom';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { getIconByName } from '@/shared/utils/iconMap';
import { cn } from '@/shared/lib/utils';

export interface MegaMenuLink {
  id: string;
  label: string;
  href: string;
  icon?: string;
  /** One line under the label. */
  description?: string;
  /** The page the person is on — highlighted and marked aria-current. */
  active?: boolean;
}

export interface MegaMenuColumn {
  id: string;
  /** Column heading; omit for a single untitled list. */
  heading?: string;
  /** Makes the heading itself a link (e.g. a module's landing page). */
  headingHref?: string;
  headingIcon?: string;
  /** Right-aligned hint beside the heading, e.g. a `G F` shortcut. */
  headingHint?: string;
  links: MegaMenuLink[];
}

/** Hover-intent delays: long enough that sweeping past a trigger does nothing. */
const OPEN_DELAY_MS = 150;
const CLOSE_DELAY_MS = 200;
/** One column's width, and the panel's ceiling (fits beside the 340px context rail at 1440). */
const COLUMN_WIDTH_PX = 216;
const PANEL_MAX_WIDTH_PX = 920;

interface MegaMenuProps {
  columns: MegaMenuColumn[];
  /**
   * The trigger: rendered through Radix `asChild`, so pass ONE focusable
   * element (a button). It receives aria-expanded / data-state.
   */
  trigger: ReactNode;
  /**
   * Wrap the trigger in a larger element that the panel is positioned against
   * and that opens it on hover — e.g. a whole tab (label link + chevron) where
   * only the chevron is the click trigger. Must return ONE element.
   */
  wrap?: (trigger: ReactNode) => ReactElement;
  /** Open on mouse hover (after a short delay) as well as on click. */
  openOnHover?: boolean;
  align?: 'start' | 'center' | 'end';
  /** Accessible name of the panel. */
  label: string;
  className?: string;
}

export function MegaMenu({
  columns,
  trigger,
  wrap,
  openOnHover = true,
  align = 'start',
  label,
  className,
}: MegaMenuProps) {
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const schedule = useCallback((next: boolean, delay: number) => {
    clearTimer();
    timer.current = setTimeout(() => setOpen(next), delay);
  }, []);

  // Any navigation closes the panel — whether from one of its links, the
  // browser's back button, or a link elsewhere on the page.
  useEffect(() => {
    clearTimer();
    setOpen(false);
  }, [pathname, search]);

  useEffect(() => clearTimer, []);

  const hoverHandlers = openOnHover
    ? {
        onPointerEnter: (e: React.PointerEvent) => {
          if (e.pointerType === 'mouse') schedule(true, OPEN_DELAY_MS);
        },
        onPointerLeave: (e: React.PointerEvent) => {
          if (e.pointerType === 'mouse') schedule(false, CLOSE_DELAY_MS);
        },
      }
    : {};

  const visibleColumns = columns.filter((c) => c.links.length > 0);
  if (visibleColumns.length === 0) return null;

  const colCount = Math.min(visibleColumns.length, 4);
  const width = Math.min(colCount * COLUMN_WIDTH_PX + 24, PANEL_MAX_WIDTH_PX);

  const triggerEl = (
    <PopoverPrimitive.Trigger asChild {...(wrap ? {} : hoverHandlers)}>
      {trigger}
    </PopoverPrimitive.Trigger>
  );

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        clearTimer();
        setOpen(next);
      }}
    >
      {wrap ? (
        <PopoverPrimitive.Anchor asChild {...hoverHandlers}>
          {wrap(triggerEl)}
        </PopoverPrimitive.Anchor>
      ) : (
        triggerEl
      )}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align={align}
          sideOffset={6}
          collisionPadding={16}
          // Always inside the viewport, even when the anchor is not: on a phone
          // a section tab can sit past the end of the scrolling tab strip, and
          // the default ('partial') keeps the panel attached to it off-screen.
          sticky="always"
          aria-label={label}
          onPointerEnter={openOnHover ? () => clearTimer() : undefined}
          onPointerLeave={
            openOnHover
              ? (e: React.PointerEvent) => {
                  if (e.pointerType === 'mouse') schedule(false, CLOSE_DELAY_MS);
                }
              : undefined
          }
          onKeyDown={moveFocusWithArrows}
          className={cn(
            'mega-menu z-50 rounded-xl border p-3 outline-none',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
            className,
          )}
          // Surface, border and shadow are the `.mega-menu` rules (nav.css);
          // only the measured width is inline.
          style={{
            width: `min(${width}px, calc(100vw - 32px))`,
            maxHeight: 'min(560px, calc(100vh - 96px))',
            overflowY: 'auto',
          }}
        >
          <div
            className="grid gap-x-2 gap-y-3"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${COLUMN_WIDTH_PX - 16}px, 1fr))` }}
          >
            {visibleColumns.map((col) => (
              <MegaMenuColumnView key={col.id} column={col} />
            ))}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function MegaMenuColumnView({ column }: { column: MegaMenuColumn }) {
  const HeadingIcon = column.headingIcon ? getIconByName(column.headingIcon) : null;
  const headingInner = (
    <>
      {HeadingIcon && <HeadingIcon className="h-3 w-3 shrink-0" />}
      <span className="flex-1 truncate">{column.heading}</span>
      {column.headingHint && (
        <kbd
          className="px-1 rounded text-[9.5px] font-mono normal-case tracking-normal"
          style={{ backgroundColor: 'var(--bg-sunken)', color: 'var(--fg-tertiary)' }}
        >
          {column.headingHint}
        </kbd>
      )}
    </>
  );
  const headingClass =
    'flex items-center gap-1.5 px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em]';

  return (
    <section aria-label={column.heading} className="min-w-0">
      {column.heading &&
        (column.headingHref ? (
          <Link
            to={column.headingHref}
            data-mega-link
            className={cn(headingClass, 'rounded-md hover:text-[var(--fg-primary)] focus-visible:outline-2')}
            style={{ color: 'var(--fg-tertiary)' }}
          >
            {headingInner}
          </Link>
        ) : (
          <div className={headingClass} style={{ color: 'var(--fg-tertiary)' }}>
            {headingInner}
          </div>
        ))}
      <ul className="space-y-0.5">
        {column.links.map((link) => {
          const Icon = link.icon ? getIconByName(link.icon) : null;
          return (
            <li key={link.id}>
              <Link
                to={link.href}
                data-mega-link
                aria-current={link.active ? 'page' : undefined}
                className={cn(
                  'mega-menu-link flex items-start gap-2 rounded-md px-2 py-1.5 transition-colors',
                  'hover:bg-[var(--bg-sunken)] focus-visible:bg-[var(--bg-sunken)] focus-visible:outline-none',
                  link.active && 'active',
                )}
              >
                {Icon && (
                  <Icon
                    className="mt-[2px] h-3.5 w-3.5 shrink-0"
                    style={{ color: link.active ? 'var(--accent)' : 'var(--fg-tertiary)' }}
                  />
                )}
                <span className="min-w-0">
                  <span
                    className="block truncate text-[12.5px] font-medium"
                    style={{ color: link.active ? 'var(--accent)' : 'var(--fg-primary)' }}
                  >
                    {link.label}
                  </span>
                  {link.description && (
                    <span className="block text-[11.5px] leading-snug" style={{ color: 'var(--fg-tertiary)' }}>
                      {link.description}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Arrow keys walk the panel's links in reading order (Home/End jump). */
function moveFocusWithArrows(e: KeyboardEvent<HTMLDivElement>) {
  const keys = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'];
  if (!keys.includes(e.key)) return;
  const links = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-mega-link]'));
  if (links.length === 0) return;
  e.preventDefault();
  const at = links.indexOf(document.activeElement as HTMLElement);
  let next: number;
  if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = links.length - 1;
  else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = at < 0 ? 0 : (at + 1) % links.length;
  else next = at <= 0 ? links.length - 1 : at - 1;
  links[next]?.focus();
}

export default MegaMenu;
