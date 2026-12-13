import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CORPORATE_NAVIGATION, type NavItem } from '@/config/navigation.unified';
import { GroupMenu, groupItemOwnsPath, groupMenuColumns } from '../GroupMenu';

const ITEMS: NavItem[] = [
  {
    id: 'finance',
    label: 'Finance',
    href: '/finance',
    icon: 'DollarSign',
    shortcut: 'G F',
    children: [
      { id: 'fin-overview', label: 'Overview', href: '/finance', icon: 'BarChart3' },
      { id: 'fin-reports', label: 'Reports', href: '/finance/reports', icon: 'FileText' },
    ],
  },
  { id: 'compliance', label: 'Compliance', href: '/compliance', icon: 'Shield' },
] as NavItem[];

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('groupMenuColumns', () => {
  it('makes one column per module, heading linked to the module with its shortcut', () => {
    const cols = groupMenuColumns(ITEMS, '/clients');
    expect(cols.map((c) => c.heading)).toEqual(['Finance', 'Compliance']);
    expect(cols[0]).toMatchObject({ headingHref: '/finance', headingHint: 'G F' });
    expect(cols[0].links.map((l) => l.label)).toEqual(['Overview', 'Reports']);
  });

  it('gives a module with no pages one link, never an empty column', () => {
    const [, compliance] = groupMenuColumns(ITEMS, '/clients');
    expect(compliance.links).toHaveLength(1);
    expect(compliance.links[0].href).toBe('/compliance');
  });

  it('lights only the most specific page', () => {
    const [finance] = groupMenuColumns(ITEMS, '/finance/reports/2026');
    expect(finance.links.filter((l) => l.active).map((l) => l.label)).toEqual(['Reports']);
  });

  it('carries no removed DawinOS module', () => {
    const hrefs = groupMenuColumns(CORPORATE_NAVIGATION, '/').flatMap((c) => [c.headingHref, ...c.links.map((l) => l.href)]);
    for (const gone of ['/design', '/inventory', '/manufacturing', '/construction', '/capital', '/advisory', '/cutlist', '/finishes']) {
      expect(hrefs.some((h) => h === gone || h?.startsWith(`${gone}/`))).toBe(false);
    }
  });
});

describe('GroupMenu', () => {
  const at = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <GroupMenu items={ITEMS} />
      </MemoryRouter>,
    );

  it('reads as active on a Group module\'s page, and not elsewhere', () => {
    expect(groupItemOwnsPath(ITEMS[0], '/finance/reports')).toBe(true);
    expect(groupItemOwnsPath(ITEMS[0], '/financial')).toBe(false);
    const { unmount } = at('/finance/reports');
    expect(screen.getByTestId('group-menu').className).toContain('active');
    unmount();
    at('/clients');
    expect(screen.getByTestId('group-menu').className).not.toContain('active');
  });

  it('renders nothing for a person with no Group module', () => {
    render(
      <MemoryRouter>
        <GroupMenu items={[]} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('group-menu')).toBeNull();
  });
});
