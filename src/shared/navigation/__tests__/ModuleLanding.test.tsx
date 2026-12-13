/**
 * The landing and the tab strip, together, in a router: opening a module lands
 * on its work list; using another tab and coming back reopens that tab; and a
 * second person on the same browser starts from the work list again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ModuleTabNav } from '@/core/components/navigation/ModuleTabNav';
import { ModuleLanding } from '../ModuleLanding';
import { useLastLocationStore } from '../lastLocation';

let uid: string | null = 'buyer';
vi.mock('@/shared/hooks', () => ({
  useAuth: () => ({ user: uid ? { uid } : null }),
}));

const TABS = [
  { id: 'orders', label: 'Client Invoices', path: '/billing/orders' },
  { id: 'queue', label: 'Inter-Company', path: '/billing/queue' },
  { id: 'overview', label: 'Overview', path: '/billing/overview' },
];

function Layout() {
  return (
    <>
      <ModuleTabNav title="Billing" tabs={TABS} />
      <Outlet />
    </>
  );
}

/** Hands the test the router's `navigate` and the address it is on. */
let go: (to: string) => void = () => {};
let at = '';
function Probe() {
  go = useNavigate();
  const location = useLocation();
  at = location.pathname;
  return null;
}

function App({ initial }: { initial: string }) {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <Probe />
      <Routes>
        <Route path="/my-tasks" element={<p>my tasks</p>} />
        <Route path="/billing" element={<Layout />}>
          <Route index element={<ModuleLanding moduleKey="/billing" fallback="/billing/orders" />} />
          <Route path="orders" element={<p>po list</p>} />
          <Route path="orders/:id" element={<p>po detail</p>} />
          <Route path="queue" element={<p>queue</p>} />
          <Route path="overview" element={<p>dashboard</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  uid = 'buyer';
  useLastLocationStore.setState({ byUser: {} });
  // jsdom has neither; ModuleTabNav observes its own header.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('opening a module', () => {
  it('lands on the work list the first time, not on the dashboard', async () => {
    render(<App initial="/billing" />);
    expect(await screen.findByText('po list')).toBeTruthy();
    expect(at).toBe('/billing/orders');
  });

  it('reopens the tab used last after working elsewhere', async () => {
    render(<App initial="/billing/queue" />);
    await screen.findByText('queue');

    act(() => go('/my-tasks'));
    act(() => go('/billing'));

    expect(await screen.findByText('queue')).toBeTruthy();
    expect(at).toBe('/billing/queue');
  });

  it('remembers the tab, never the record that was open under it', async () => {
    render(<App initial="/billing/orders/PO-1" />);
    await screen.findByText('po detail');

    act(() => go('/billing'));
    expect(at).toBe('/billing/orders');
  });

  it('starts the next person on the work list, not on the last person\'s tab', async () => {
    const { unmount } = render(<App initial="/billing/queue" />);
    await screen.findByText('queue');
    unmount();

    uid = 'planner';
    render(<App initial="/billing" />);
    expect(await screen.findByText('po list')).toBeTruthy();
  });
});
