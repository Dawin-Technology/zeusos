import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_REMEMBERED_MODULES,
  moduleKeyForTabs,
  navOwnsPath,
  recallOrgPath,
  recallTab,
  resolveModuleLanding,
  resolveOrgLanding,
  resolveSidebarHref,
  tabAddress,
  useLastLocationStore,
  withRememberedTab,
} from '../lastLocation';

describe('moduleKeyForTabs', () => {
  it('is the prefix every tab shares', () => {
    expect(moduleKeyForTabs([{ path: '/finance/overview' }, { path: '/finance/cash-flow' }])).toBe('/finance');
    expect(moduleKeyForTabs([{ path: '/strategy/kpi/list' }, { path: '/strategy/kpi/library' }])).toBe('/strategy/kpi');
  });

  it('is null when the tabs share nothing (HR: /hr/* beside /performance/*)', () => {
    expect(moduleKeyForTabs([{ path: '/hr/employees' }, { path: '/performance/reviews' }])).toBeNull();
    expect(moduleKeyForTabs([])).toBeNull();
  });
});

describe('tabAddress', () => {
  it('keeps the query string that selects a tab', () => {
    expect(tabAddress({ path: '/crm', search: 'tab=deals' })).toBe('/crm?tab=deals');
    expect(tabAddress({ path: '/crm', search: '' })).toBe('/crm');
    expect(tabAddress({ path: '/crm' })).toBe('/crm');
  });
});

describe('resolveModuleLanding', () => {
  it('uses the remembered tab when it is a page of this module', () => {
    expect(resolveModuleLanding('/billing', '/billing/intercompany', '/billing/client-invoices')).toBe('/billing/intercompany');
  });

  it('falls back when nothing is remembered, or the memory is another module, or the root itself', () => {
    expect(resolveModuleLanding('/billing', undefined, '/billing/client-invoices')).toBe('/billing/client-invoices');
    expect(resolveModuleLanding('/billing', '/finance/overview', '/billing/client-invoices')).toBe('/billing/client-invoices');
    expect(resolveModuleLanding('/billing', '/billing', '/billing/client-invoices')).toBe('/billing/client-invoices');
    expect(resolveModuleLanding('/hr', '/hrx/thing', '/hr/employees')).toBe('/hr/employees');
  });
});

describe('resolveSidebarHref', () => {
  const tabs = { '/finance': '/finance/cash-flow', '/strategy/kpi': '/strategy/kpi/library' };

  it('reopens the last tab of the module the entry points into', () => {
    expect(resolveSidebarHref('/finance/overview', tabs, '/clients')).toBe('/finance/cash-flow');
  });

  it('goes to the module home when already inside it, so the link is never a no-op', () => {
    expect(resolveSidebarHref('/finance/overview', tabs, '/finance/cash-flow')).toBe('/finance/overview');
  });

  it('leaves entries with no memory, and the dashboard, alone', () => {
    expect(resolveSidebarHref('/clients', tabs, '/finance/overview')).toBe('/clients');
    expect(resolveSidebarHref('/', tabs, '/finance/overview')).toBe('/');
    expect(resolveSidebarHref('/finance/overview', undefined, '/')).toBe('/finance/overview');
  });
});

describe('navOwnsPath / resolveOrgLanding', () => {
  const brandNav = [
    { href: '/delivery/inbox' },
    { href: '/media' },
    { href: '/hr/employees', children: [{ href: '/performance/reviews' }] },
  ];

  it('a sidebar lists a page under any of its entries or their pages', () => {
    expect(navOwnsPath(brandNav, '/media/plans/abc')).toBe(true);
    expect(navOwnsPath(brandNav, '/delivery/iwo/1?x=1')).toBe(true);
    expect(navOwnsPath(brandNav, '/performance/goals')).toBe(true);
  });

  it('does not list the dashboard, or a module it has no entry for', () => {
    expect(navOwnsPath([{ href: '/' }, ...brandNav], '/')).toBe(false);
    expect(navOwnsPath(brandNav, '/traffic')).toBe(false);
    expect(navOwnsPath(brandNav, '/mediator')).toBe(false);
  });

  it('switching lands on the remembered page while the organisation still lists it', () => {
    expect(resolveOrgLanding({ remembered: '/media/plans', navItems: brandNav, defaultPath: '/' })).toBe('/media/plans');
  });

  it('switching lands on the default for a page the organisation does not list, or no memory', () => {
    // A parent-only page remembered under a brand that has since lost it.
    expect(resolveOrgLanding({ remembered: '/traffic/queue', navItems: brandNav, defaultPath: '/' })).toBe('/');
    expect(resolveOrgLanding({ remembered: undefined, navItems: brandNav, defaultPath: '/' })).toBe('/');
  });
});

describe('withRememberedTab', () => {
  it('moves a module to the newest slot and drops the oldest past the cap', () => {
    let tabs: Record<string, string> = {};
    for (let i = 0; i < MAX_REMEMBERED_MODULES; i += 1) tabs = withRememberedTab(tabs, `/m${i}`, `/m${i}/a`);
    tabs = withRememberedTab(tabs, '/m0', '/m0/b');
    tabs = withRememberedTab(tabs, '/new', '/new/a');
    expect(Object.keys(tabs)).toHaveLength(MAX_REMEMBERED_MODULES);
    expect(tabs['/m0']).toBe('/m0/b');
    expect(tabs['/m1']).toBeUndefined();
    expect(tabs['/new']).toBe('/new/a');
  });
});

describe('the store', () => {
  beforeEach(() => {
    useLastLocationStore.setState({ byUser: {} });
  });

  it('keeps each person\'s places apart', () => {
    const { rememberTab, rememberOrgPath } = useLastLocationStore.getState();
    rememberTab('ann', '/finance', '/finance/cash-flow');
    rememberOrgPath('ann', 'zeus-digital', '/media');
    expect(recallTab('ann', '/finance')).toBe('/finance/cash-flow');
    expect(recallOrgPath('ann', 'zeus-digital')).toBe('/media');
    expect(recallTab('ben', '/finance')).toBeUndefined();
    expect(recallOrgPath('ben', 'zeus-digital')).toBeUndefined();
    expect(recallTab(undefined, '/finance')).toBeUndefined();
  });

  it('keeps each organisation\'s page apart', () => {
    const { rememberOrgPath } = useLastLocationStore.getState();
    rememberOrgPath('ann', 'zeus-group', '/billing/intercompany');
    rememberOrgPath('ann', 'labyrinth', '/production');
    expect(recallOrgPath('ann', 'zeus-group')).toBe('/billing/intercompany');
    expect(recallOrgPath('ann', 'labyrinth')).toBe('/production');
    expect(recallOrgPath('ann', 'odd-gorilla')).toBeUndefined();
  });
});
