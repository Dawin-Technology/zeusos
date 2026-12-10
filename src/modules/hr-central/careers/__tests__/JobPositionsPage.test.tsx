/**
 * /hr/positions: brands by name, the advert's state on the website, and a
 * load fault that is not an empty list.
 */
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

let rows: unknown[] = [];
let fault: Error | null = null;

vi.mock('../services/jobPositionService', () => ({
  subscribeToJobPositions: (onData: (r: unknown[]) => void, onError: (e: Error) => void) => {
    if (fault) onError(fault);
    else onData(rows);
    return () => undefined;
  },
}));

import JobPositionsPage from '../pages/JobPositionsPage';

describe('JobPositionsPage', () => {
  it('lists a position with its brand, status, advert state and applications', () => {
    fault = null;
    rows = [{ id: 'p1', title: 'Art Director', number: 'JOB-LAB-2026-001', companyId: 'labyrinth', status: 'open', advertState: 'pending', applicationCount: 3 }];
    render(<MemoryRouter><JobPositionsPage /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Art Director' })).toHaveAttribute('href', '/hr/positions/p1');
    expect(screen.getByText('JOB-LAB-2026-001')).toBeInTheDocument();
    expect(screen.getByText('Labyrinth')).toBeInTheDocument();
    expect(screen.getByText('Awaiting approval')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows a load fault, not "No positions here"', () => {
    fault = new Error('permission-denied');
    render(<MemoryRouter><JobPositionsPage /></MemoryRouter>);
    expect(screen.getByText('Could not load positions')).toBeInTheDocument();
    expect(screen.queryByText('No positions here')).toBeNull();
  });
});
