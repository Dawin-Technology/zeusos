import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ModuleTabNav, type TabNavItem } from '../ModuleTabNav';
import { recallTab, useLastLocationStore } from '@/shared/navigation/lastLocation';
import { useShellChromeStore } from '@/shared/stores/shellChromeStore';

let uid: string | null = 'ann';
vi.mock('@/shared/hooks', () => ({ useAuth: () => ({ user: uid ? { uid } : null }) }));

const TABS: TabNavItem[] = [
  { id: 'overview', label: 'Overview', path: '/finance/overview' },
  { id: 'cash', label: 'Cash & Forecast', path: '/finance/cash-flow', matchPaths: ['/finance/forecast'] },
  { id: 'ops', label: 'Operations', path: '/finance/operations' },
];

function desktop(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}

const at = (path: string, ui: React.ReactNode) => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

beforeEach(() => {
  uid = 'ann';
  useLastLocationStore.setState({ byUser: {} });
  useShellChromeStore.setState({ entries: [] });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  desktop(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ModuleTabNav on desktop', () => {
  it('renders tabs only and hands its title to the top bar', () => {
    at('/finance/overview', <ModuleTabNav title="Finance" subtitle="Reporting" tabs={TABS} />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(useShellChromeStore.getState().entries[0]).toMatchObject({ title: 'Finance', subtitle: 'Reporting' });
    expect(screen.getByRole('navigation', { name: 'Module sections' })).toBeTruthy();
  });

  it('withdraws its title when it unmounts', () => {
    const { unmount } = at('/finance/overview', <ModuleTabNav title="Finance" tabs={TABS} />);
    unmount();
    expect(useShellChromeStore.getState().entries).toHaveLength(0);
  });

  it('keeps the module actions, at the end of the tab strip', () => {
    at('/finance/overview', <ModuleTabNav title="Finance" tabs={TABS} rightContent={<button type="button">Export</button>} />);
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  it('is hidden when there is neither a tab nor an action to show', () => {
    at('/x', <ModuleTabNav title="Settings" tabs={[]} />);
    expect(screen.getByTestId('module-header').className).toContain('hidden');
  });

  it('marks one tab current, and matchPaths lights a section head', () => {
    at('/finance/forecast/2027', <ModuleTabNav title="Finance" tabs={TABS} />);
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current.map((a) => a.textContent)).toEqual(['Cash & Forecast']);
  });

  it('matches query-string tabs on the query, with an empty search as the default tab', () => {
    const tabs: TabNavItem[] = [
      { id: 'all', label: 'All', path: '/crm', search: '' },
      { id: 'deals', label: 'Deals', path: '/crm', search: 'tab=deals' },
    ];
    const { unmount } = at('/crm?tab=deals', <ModuleTabNav title="CRM" tabs={tabs} />);
    expect(screen.getByRole('link', { name: 'Deals' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'All' }).getAttribute('aria-current')).toBeNull();
    unmount();
    at('/crm', <ModuleTabNav title="CRM" tabs={tabs} />);
    expect(screen.getByRole('link', { name: 'All' }).getAttribute('aria-current')).toBe('page');
  });

  it('moves focus across the tabs with the arrow keys, Home and End', () => {
    at('/finance/overview', <ModuleTabNav title="Finance" tabs={TABS} />);
    const [first, second, third] = screen.getAllByRole('link');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'End' });
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(third, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(third);
  });

  it('grows a pages button on a tab that has a menu, and the label still links', () => {
    const tabs: TabNavItem[] = [
      {
        ...TABS[0],
        menu: [{ id: 'c', heading: 'Reports', links: [{ id: 'pl', label: 'P&L', href: '/finance/reports/pl' }] }],
      },
      TABS[2],
    ];
    at('/finance/overview', <ModuleTabNav title="Finance" tabs={tabs} />);
    expect(screen.getByRole('button', { name: 'All Overview pages' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('href')).toBe('/finance/overview');
    expect(screen.queryByRole('button', { name: 'All Operations pages' })).toBeNull();
  });
});

describe('ModuleTabNav tab memory', () => {
  it('remembers the tab the person is on, under the module the tabs share', () => {
    at('/finance/cash-flow', <ModuleTabNav title="Finance" tabs={TABS} />);
    expect(recallTab('ann', '/finance')).toBe('/finance/cash-flow');
  });

  it('remembers the tab, not the record open under it', () => {
    at('/finance/operations/PO-9', <ModuleTabNav title="Finance" tabs={TABS} />);
    expect(recallTab('ann', '/finance')).toBe('/finance/operations');
  });

  it('remembers nothing when signed out, or when the tabs share no module', () => {
    uid = null;
    const { unmount } = at('/finance/cash-flow', <ModuleTabNav title="Finance" tabs={TABS} />);
    expect(useLastLocationStore.getState().byUser).toEqual({});
    unmount();
    uid = 'ann';
    at('/hr/employees', (
      <ModuleTabNav
        title="HR"
        tabs={[
          { id: 'e', label: 'Employees', path: '/hr/employees' },
          { id: 'p', label: 'Performance', path: '/performance/reviews' },
        ]}
      />
    ));
    expect(useLastLocationStore.getState().byUser).toEqual({});
  });
});

describe('ModuleTabNav with a named module', () => {
  const HR_TABS: TabNavItem[] = [
    { id: 'e', label: 'Employees', path: '/hr/employees' },
    { id: 'l', label: 'Leave', path: '/hr/leave' },
    { id: 'p', label: 'Performance', path: '/performance/reviews' },
  ];

  it('remembers a tab under the module even though the strip links elsewhere too', () => {
    at('/hr/leave', <ModuleTabNav title="HR" tabs={HR_TABS} moduleKey="/hr" />);
    expect(recallTab('ann', '/hr')).toBe('/hr/leave');
  });

  it('does not remember a tab that leads out of the module', () => {
    at('/performance/reviews', <ModuleTabNav title="HR" tabs={HR_TABS} moduleKey="/hr" />);
    expect(recallTab('ann', '/hr')).toBeUndefined();
  });
});

describe('ModuleTabNav below desktop', () => {
  it('keeps its own title row, since the top bar has no crumb there', () => {
    desktop(false);
    at('/finance/overview', (
      <ModuleTabNav title="Finance" subtitle="Reporting" tabs={TABS} backPath="/" rightContent={<button type="button">Export</button>} />
    ));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Finance');
    expect(screen.getByText('Reporting')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });
});
