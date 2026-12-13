import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ModuleTabNav } from '@/core/components/navigation/ModuleTabNav';
import { useShellChromeStore } from '@/shared/stores/shellChromeStore';
import { TopBarCrumb } from '../TopBarCrumb';

vi.mock('@/shared/hooks', () => ({ useAuth: () => ({ user: { uid: 'ann' } }) }));

const TABS = [
  { id: 'a', label: 'Client Invoices', path: '/billing/client-invoices' },
  { id: 'b', label: 'Inter-Company', path: '/billing/intercompany' },
];

beforeEach(() => {
  useShellChromeStore.setState({ entries: [] });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  // Desktop: the width at which the top bar, and so the crumb, exists.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TopBarCrumb', () => {
  it('shows the organisation alone when the page has no module header or sidebar entry', () => {
    render(<MemoryRouter><TopBarCrumb root="Zeus Digital" /></MemoryRouter>);
    expect(screen.getByTestId('topbar-crumb').textContent).toBe('Zeus Digital');
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('falls back to the sidebar entry, which is not the page heading', () => {
    render(<MemoryRouter><TopBarCrumb root="Zeus Group" fallbackTitle="Clients" /></MemoryRouter>);
    expect(screen.getByText('Clients')).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('carries the mounted module header: title as the h1, subtitle, back link', () => {
    render(
      <MemoryRouter initialEntries={['/billing/intercompany']}>
        <TopBarCrumb root="Zeus Group" fallbackTitle="Billing & Inter-Co" />
        <ModuleTabNav title="Billing" subtitle="Client invoices" tabs={TABS} backPath="/" backLabel="Dashboard" />
      </MemoryRouter>,
    );
    const crumb = screen.getByTestId('topbar-crumb');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Billing');
    expect(crumb.textContent).toContain('Zeus Group');
    expect(crumb.textContent).toContain('Client invoices');
    expect(screen.getByLabelText('Dashboard').getAttribute('href')).toBe('/');
    // On desktop the header itself keeps no second title.
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
