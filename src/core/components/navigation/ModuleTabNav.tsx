/**
 * ModuleTabNav
 * Sticky module header. Hand-ported from DawinOS's compact chrome: on desktop
 * the title row is GONE. The title, subtitle and back link are published to
 * the shell, which shows them as a crumb in the top bar (shellChromeStore),
 * and what is left is the child-route tab strip, with the module's actions
 * (`rightContent`) at its right end.
 *
 * Below the desktop breakpoint the top bar has no room for a crumb, so the
 * title row stays where it was.
 *
 * The strip also remembers the tab each person used last (lastLocation), so
 * the sidebar entry and the module's index route (`ModuleLanding`) can reopen
 * it.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronLeft, type LucideIcon } from 'lucide-react';
import { MegaMenu, type MegaMenuColumn } from './MegaMenu';
import { getIconByName } from '@/shared/utils/iconMap';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/core/components/ui/button';
import { useIsInnermostChrome, useShellChromeStore } from '@/shared/stores/shellChromeStore';
import { useAuth } from '@/shared/hooks';
import { moduleKeyForTabs, tabAddress, useLastLocationStore } from '@/shared/navigation/lastLocation';

export interface TabNavItem {
  id: string;
  label: string;
  path: string;
  icon?: string | LucideIcon;
  badge?: number | string;
  exact?: boolean;
  /**
   * Optional query string (without the leading `?`, e.g. `"tab=products"`) that
   * this tab sets. Use for modules whose tabs share one pathname and switch via
   * a `?tab=` param. When set, active-state is matched on the pathname + this
   * search param instead of the pathname alone. An empty string (`""`) marks
   * the default tab (active only when no competing `tab` param is present).
   */
  search?: string;
  /**
   * Additional pathname prefixes that light this tab up. Use for tabs that act
   * as a section head over several sibling routes.
   */
  matchPaths?: string[];
  /**
   * The pages under this tab, as mega-menu columns. When given, the tab grows
   * a chevron that opens a panel of every page (hover or click): the way into
   * a section whose pages are too many for one row. Clicking the label still
   * navigates to `path`, exactly as a tab without a menu does.
   */
  menu?: MegaMenuColumn[];
}

export interface ModuleTabNavProps {
  title: string;
  subtitle?: string;
  tabs: TabNavItem[];
  backPath?: string;
  backLabel?: string;
  /** Deprecated — accent now derives from --accent CSS var. Retained for API back-compat. */
  accentColor?: string;
  className?: string;
  rightContent?: React.ReactNode;
  /**
   * The module these tabs belong to, for tab memory, when it cannot be read
   * off the tabs: a strip that also links into other modules (HR's tabs reach
   * `/performance` and `/strategy`) shares no prefix. Only tabs under this
   * path are remembered. Defaults to the prefix every tab shares.
   */
  moduleKey?: string;
}

/** The shell's desktop breakpoint: where the top bar (and its crumb) appears. */
const DESKTOP_QUERY = '(min-width: 1024px)';

function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(
    () => typeof window.matchMedia !== 'function' || window.matchMedia(DESKTOP_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mql = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e: MediaQueryListEvent) => setDesktop(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return desktop;
}

export function ModuleTabNav({
  title,
  subtitle,
  tabs,
  backPath,
  backLabel = 'Back',
  className,
  rightContent,
  moduleKey: moduleKeyProp,
}: ModuleTabNavProps) {
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const isDesktop = useIsDesktop();

  // Hand the title to the shell's top bar. The node rides along so nested
  // module headers (Strategy → KPIs) can be told apart by document order.
  const chromeId = useId();
  const publishChrome = useShellChromeStore((s) => s.publish);
  const withdrawChrome = useShellChromeStore((s) => s.withdraw);
  useLayoutEffect(() => {
    publishChrome(chromeId, { title, subtitle, backPath, backLabel }, sentinelRef.current);
  }, [chromeId, publishChrome, title, subtitle, backPath, backLabel]);
  useLayoutEffect(() => () => withdrawChrome(chromeId), [chromeId, withdrawChrome]);
  const innermost = useIsInnermostChrome(chromeId);

  // Drop a sentinel above the sticky bar; when it scrolls out of view, the
  // bar is "stuck" and gets a soft shadow. The page scrolls at the document,
  // so the viewport is the right root.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting), { threshold: 0 });
    io.observe(node);
    return () => io.disconnect();
  }, []);

  // ←/→ move focus across the tabs (Home/End jump): the strip reads as one control.
  const onTabsKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    const links = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('.module-tab-link:not(.module-tab-menu-btn)'),
    );
    const at = links.indexOf(document.activeElement as HTMLElement);
    if (at < 0 || links.length === 0) return;
    e.preventDefault();
    const next =
      e.key === 'Home' ? 0
      : e.key === 'End' ? links.length - 1
      : e.key === 'ArrowRight' ? (at + 1) % links.length
      : (at - 1 + links.length) % links.length;
    links[next]?.focus();
  };

  const getIcon = (icon?: string | LucideIcon) => {
    if (!icon) return null;
    if (typeof icon === 'string') {
      const Icon = getIconByName(icon);
      return Icon ? <Icon className="h-3.5 w-3.5" /> : null;
    }
    const IconComponent = icon;
    return <IconComponent className="h-3.5 w-3.5" />;
  };

  const isActive = (tab: TabNavItem) => {
    // Query-param driven tabs (shared pathname, switch via ?tab=…).
    if (tab.search !== undefined) {
      if (location.pathname !== tab.path) return false;
      const have = new URLSearchParams(location.search);
      if (tab.search === '') {
        // Default tab: active only when no competing `tab` param is set.
        return !have.get('tab');
      }
      const want = new URLSearchParams(tab.search);
      for (const [k, v] of want) {
        if (have.get(k) !== v) return false;
      }
      return true;
    }
    const matchesPrefix = (p: string) => location.pathname === p || location.pathname.startsWith(p + '/');
    if (tab.exact ? location.pathname === tab.path : matchesPrefix(tab.path)) return true;
    return (tab.matchPaths ?? []).some(matchesPrefix);
  };

  // Remember the tab this person is on, so the sidebar entry and the module's
  // index route (`ModuleLanding`) can reopen it. The most specific match wins:
  // a section head lit by `matchPaths` must not shadow the tab whose own path
  // matched.
  const { user } = useAuth();
  const rememberTab = useLastLocationStore((s) => s.rememberTab);
  const moduleKey = moduleKeyProp ?? moduleKeyForTabs(tabs);
  const activeTab = tabs.filter(isActive).sort((a, b) => b.path.length - a.path.length)[0];
  const activeAddress = activeTab ? tabAddress(activeTab) : null;
  useEffect(() => {
    if (!user?.uid || !moduleKey || !activeAddress) return;
    // A tab that leads out of the module is not one of its places.
    if (!activeAddress.split('?')[0].startsWith(`${moduleKey}/`)) return;
    rememberTab(user.uid, moduleKey, activeAddress);
  }, [user?.uid, moduleKey, activeAddress, rememberTab]);

  // On desktop the actions ride the tab strip, and only the innermost header
  // shows them when module headers nest.
  const stripActions = isDesktop && innermost ? rightContent : null;
  // Desktop with no tabs and no actions: the crumb is the whole header.
  const barEmpty = isDesktop && tabs.length === 0 && !stripActions;

  // Below desktop only: on desktop the shell's top bar carries the title.
  const titleRow = isDesktop ? null : (
    <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 pt-3.5 pb-2.5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {backPath && (
            <NavLink to={backPath}>
              <Button variant="ghost" size="sm" className="gap-1 h-7 px-2 text-[12px] text-[var(--fg-secondary)]">
                <ChevronLeft className="h-3.5 w-3.5" />
                {backLabel}
              </Button>
            </NavLink>
          )}
          <div className="min-w-0">
            <h1
              className="text-[19px] font-semibold leading-tight truncate"
              style={{ letterSpacing: '-0.015em', color: 'var(--fg-primary)' }}
            >
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1 text-[12.5px] truncate" style={{ color: 'var(--fg-secondary)' }}>
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {rightContent && <div className="flex items-center gap-2 shrink-0">{rightContent}</div>}
      </div>
    </div>
  );

  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" />
      <div
        // Surface, border, sticky offset and the stuck shadow are the
        // `.module-header` rules (nav.css), keyed on data-scrolled.
        data-scrolled={scrolled ? 'true' : 'false'}
        data-testid="module-header"
        className={cn('module-header sticky z-30', barEmpty && 'hidden', className)}
      >
        {titleRow}

        {/* ──────────── Tab strip (+ module actions on desktop) ──────────── */}
        {(tabs.length > 0 || stripActions) && (
          <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 flex items-end justify-between gap-4">
            <nav
              className="module-tabs flex gap-0.5 overflow-x-auto overflow-y-hidden min-w-0"
              style={{ marginBottom: '-1px' }}
              aria-label="Module sections"
              onKeyDown={onTabsKeyDown}
            >
              {tabs.map((tab) => {
                const active = isActive(tab);
                const hasMenu = (tab.menu ?? []).some((col) => col.links.length > 0);
                const link = (
                  <Link
                    key={tab.id}
                    to={tab.search !== undefined ? { pathname: tab.path, search: tab.search } : tab.path}
                    // A plain Link, not a NavLink: react-router's own prefix
                    // match would set `aria-current` and an `active` class on
                    // tabs this strip does not consider current. `isActive(tab)`
                    // (exact / search / matchPaths aware) is the single authority.
                    className={cn(
                      'module-tab-link inline-flex items-center gap-1.5 whitespace-nowrap',
                      'pt-2.5 pb-3 text-[12.5px] font-medium transition-colors',
                      hasMenu ? 'pl-3 pr-1' : 'px-3',
                      'border-b-2',
                      active && 'active',
                    )}
                    aria-current={active ? 'page' : undefined}
                  >
                    {getIcon(tab.icon)}
                    <span>{tab.label}</span>
                    {tab.badge !== undefined && (
                      <span
                        className="ml-0.5 px-1.5 py-0.5 text-[10.5px] rounded-full font-medium"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-sunken)',
                          color: active ? 'var(--accent)' : 'var(--fg-tertiary)',
                        }}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </Link>
                );
                if (!hasMenu) return link;
                return (
                  <MegaMenu
                    key={tab.id}
                    label={`${tab.label} pages`}
                    columns={tab.menu ?? []}
                    wrap={(trigger) => (
                      <div className="inline-flex items-stretch shrink-0" data-tab-with-menu={tab.id}>
                        {link}
                        {trigger}
                      </div>
                    )}
                    trigger={
                      <button
                        type="button"
                        aria-label={`All ${tab.label} pages`}
                        className={cn(
                          'module-tab-link module-tab-menu-btn inline-flex items-center pl-0.5 pr-2',
                          'border-b-2 transition-colors data-[state=open]:text-[var(--fg-primary)]',
                          active && 'active',
                        )}
                      >
                        <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
                      </button>
                    }
                  />
                );
              })}
            </nav>
            {stripActions && <div className="module-header-actions">{stripActions}</div>}
          </div>
        )}
      </div>
    </>
  );
}

export default ModuleTabNav;
