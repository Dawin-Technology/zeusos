import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { NavItem } from '@/config/navigation.unified';
import { ModulesSheet, type ModulesSheetBlock } from '../ModulesSheet';

const item = (id: string, label: string, href: string) => ({ id, label, href, icon: 'Circle' }) as NavItem;

const BLOCKS: ModulesSheetBlock[] = [
  { id: 'delivery', label: 'Delivery', items: [item('media', 'Media', '/media'), item('production', 'Production', '/production')] },
  { id: 'empty', label: 'Commercial', items: [] },
  { id: 'group', label: 'Group', items: [item('finance', 'Finance', '/finance/overview')] },
];

function Harness({ navTarget = (i: NavItem) => i.href }: { navTarget?: (i: NavItem) => string }) {
  const [open, setOpen] = useState(true);
  return (
    <MemoryRouter initialEntries={['/media']}>
      <button type="button" onClick={() => setOpen(true)}>open</button>
      <ModulesSheet
        open={open}
        onOpenChange={setOpen}
        blocks={BLOCKS}
        isActiveItem={(i) => i.id === 'media'}
        navTarget={navTarget}
      />
      <Routes>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

import { useLocation } from 'react-router-dom';
function LocationProbe() {
  return <p data-testid="at">{useLocation().pathname}</p>;
}

describe('ModulesSheet', () => {
  it('lists the blocks it is given, and skips an empty one', () => {
    render(<Harness />);
    expect(screen.getByRole('dialog', { name: 'Modules' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Delivery' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Group' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Commercial' })).toBeNull();
  });

  it('marks the module the page belongs to', () => {
    render(<Harness />);
    expect(screen.getByRole('link', { name: 'Media' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Production' }).getAttribute('aria-current')).toBeNull();
  });

  it('links each tile where the shell says (the remembered tab)', () => {
    render(<Harness navTarget={(i) => (i.id === 'finance' ? '/finance/cash-flow' : i.href)} />);
    expect(screen.getByRole('link', { name: 'Finance' }).getAttribute('href')).toBe('/finance/cash-flow');
  });

  it('closes when a tile navigates, and when the current page\'s tile is tapped', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('link', { name: 'Production' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('at').textContent).toBe('/production');

    fireEvent.click(screen.getByText('open'));
    fireEvent.click(await screen.findByRole('link', { name: 'Production' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
