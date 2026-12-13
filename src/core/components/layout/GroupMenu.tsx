import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { Building2, ChevronDown } from 'lucide-react';
import { CORPORATE_NAVIGATION, type NavItem } from '@/config/navigation.unified';
import { MegaMenu, type MegaMenuColumn } from '@/core/components/navigation/MegaMenu';
import { cn } from '@/shared/lib/utils';

interface GroupMenuProps {
  items?: NavItem[];
  className?: string;
}

const isAtPath = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + '/');

/** Whether the route is one of the item's own pages. */
export function groupItemOwnsPath(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.children ?? []).map((c) => c.href)].some((href) => isAtPath(pathname, href));
}

/**
 * The shared-service list as mega-menu columns: one column per module (its
 * heading links to the module, with its `G <letter>` shortcut hint), listing
 * the module's own pages. A module with no pages listed is one link under its
 * heading, so it is never an empty column.
 */
export function groupMenuColumns(items: NavItem[], pathname: string): MegaMenuColumn[] {
  return items.map((item) => {
    const pages = item.children?.length ? item.children : [{ ...item, description: undefined }];
    // The most specific page wins, so a module's dashboard (often its own
    // href) does not light up on every page under it.
    const activeHref = pages
      .map((p) => p.href)
      .filter((href) => isAtPath(pathname, href))
      .sort((a, b) => b.length - a.length)[0];
    return {
      id: item.id,
      heading: item.label,
      headingHref: item.href,
      headingIcon: item.icon,
      headingHint: item.shortcut,
      links: pages.map((p) => ({
        id: p.id,
        label: p.label,
        href: p.href,
        icon: p.icon,
        description: p.description,
        active: p.href === activeHref,
      })),
    };
  });
}

/**
 * Zeus Group's shared services (Strategy, HR, Finance, Compliance, Market
 * Intelligence, AI Intelligence) as ONE menu button. Hand-ported from DawinOS.
 *
 * Replaces the "Corporate" pill row that was the top bar's second line: that
 * height goes back to the page. The button reads as active while the current
 * route IS one of the group's modules, so the top bar still says where you
 * are. The panel is a mega menu, every module with its pages, so a page two
 * levels down (HR → Payroll, Finance → Reports) is one click from anywhere.
 * Each module keeps its `G <letter>` shortcut hint (see useGlobalShortcuts).
 */
export function GroupMenu({ items = CORPORATE_NAVIGATION, className }: GroupMenuProps) {
  const { pathname } = useLocation();
  const active = items.some((item) => groupItemOwnsPath(item, pathname));
  const columns = useMemo(() => groupMenuColumns(items, pathname), [items, pathname]);

  if (items.length === 0) return null;

  return (
    <MegaMenu
      label="Zeus Group shared services"
      columns={columns}
      trigger={
        <button
          type="button"
          className={cn('group-menu-btn', active && 'active', className)}
          data-testid="group-menu"
        >
          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
          Group
          <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
        </button>
      }
    />
  );
}

export default GroupMenu;
