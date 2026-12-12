/**
 * SalaryRevisionPanel render tests.
 *
 * These exist because the panel could not be verified in the running app —
 * the employee page needs an authenticated session, so every UI change on
 * this branch shipped unseen. Rendering it here is the substitute: it
 * proves the component mounts, and pins the two things a reader must not
 * be misled about — unpaid arrears, and a load failure that would otherwise
 * look like "no revisions".
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { SalaryRevision } from '../../types/payroll.types';

const listSalaryRevisions = vi.fn();
const cancelSalaryRevision = vi.fn();

vi.mock('../../services/salary-revision.service', () => ({
  listSalaryRevisions: (...args: unknown[]) => listSalaryRevisions(...args),
  cancelSalaryRevision: (...args: unknown[]) => cancelSalaryRevision(...args),
  createSalaryRevision: vi.fn(),
  previewArrears: vi.fn(),
}));

import { SalaryRevisionPanel } from '../SalaryRevisionPanel';

function revision(over: Partial<SalaryRevision> = {}): SalaryRevision {
  return {
    id: 'rev-1',
    employeeId: 'emp-1',
    effectiveDate: new Date('2026-01-01'),
    previousBasicSalary: 325_195,
    newBasicSalary: 517_494,
    previousAllowances: [],
    newAllowances: [],
    retroactiveMonths: 5,
    retroactiveAmount: 961_495,
    arrearsPeriods: [
      { period: '2026-01', amount: 192_299 },
      { period: '2026-02', amount: 192_299 },
    ],
    reason: 'Promotion to senior grade',
    approvedBy: 'user-1',
    approvedAt: new Date('2026-06-15'),
    status: 'pending',
    createdAt: new Date('2026-06-15'),
    ...over,
  };
}

function renderPanel() {
  return render(
    <SalaryRevisionPanel
      employeeId="emp-1"
      employeeName="Ronald Aweko"
      currentBasicSalary={517_494}
      currentUserId="user-1"
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('SalaryRevisionPanel', () => {
  it('renders a pending revision with its amount and period breakdown', async () => {
    listSalaryRevisions.mockResolvedValue([revision()]);
    renderPanel();

    await waitFor(() => expect(screen.getByText(/Promotion to senior grade/)).toBeTruthy());

    expect(screen.getByText('325,195 → 517,494')).toBeTruthy();
    expect(screen.getByText('961,495')).toBeTruthy();
    expect(screen.getByText(/2026-01: 192,299/)).toBeTruthy();
  });

  it('states unpaid arrears as money owed, not just a status', async () => {
    listSalaryRevisions.mockResolvedValue([revision()]);
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText(/961,495 in arrears is owed and unpaid/)).toBeTruthy()
    );
    // Scoped to the alert's own wording — "next payslip calculated" alone
    // also matches the card description.
    expect(screen.getByText(/taxed in that month/)).toBeTruthy();
  });

  it('does NOT count settled or cancelled revisions as owed', async () => {
    listSalaryRevisions.mockResolvedValue([
      revision({ id: 'a', status: 'applied', appliedToPayrollPeriod: '2026-06' }),
      revision({ id: 'b', status: 'cancelled' }),
    ]);
    renderPanel();

    await waitFor(() => expect(screen.getByText(/Settled on the 2026-06 payslip/)).toBeTruthy());
    expect(screen.queryByText(/is owed and unpaid/)).toBeNull();
  });

  it('surfaces a load failure instead of rendering an empty list', async () => {
    // An empty panel would read as "no revisions", which is a different
    // fact from "could not load them" — and would hide money owed.
    listSalaryRevisions.mockRejectedValue(new Error('permission-denied'));
    renderPanel();

    await waitFor(() => expect(screen.getByText('permission-denied')).toBeTruthy());
    expect(screen.queryByText(/No salary revisions recorded/)).toBeNull();
  });

  it('shows an explanatory empty state when there genuinely are none', async () => {
    listSalaryRevisions.mockResolvedValue([]);
    renderPanel();

    await waitFor(() => expect(screen.getByText(/No salary revisions recorded/)).toBeTruthy());
    expect(screen.queryByText(/is owed and unpaid/)).toBeNull();
  });

  it('flags periods with no payslip as excluded from the total', async () => {
    listSalaryRevisions.mockResolvedValue([
      revision({ arrearsGaps: ['2025-11', '2025-12'] }),
    ]);
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText(/No payslip for 2025-11, 2025-12/)).toBeTruthy()
    );
    expect(screen.getByText(/not included in the total/)).toBeTruthy();
  });
});
