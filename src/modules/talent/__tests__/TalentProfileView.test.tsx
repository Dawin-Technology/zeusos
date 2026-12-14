/**
 * TalentProfileView render tests: what the roster entry shows and offers.
 * The page cannot be opened with data under the dev bypass, so these stand
 * in for looking at it.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { FreelancerContract } from '../types/freelancer-contract.types';
import type { TalentInvoice } from '../types/talent-invoice.types';
import type { TalentProfile } from '../types/talent-profile.types';

vi.mock('@/shared/people', () => ({
  PersonName: ({ id }: { id?: string }) => <span>{id ? 'Grace Achieng' : '—'}</span>,
  EmployeePicker: () => null,
  usePeopleDirectory: () => ({ nameOf: (id: string) => id, lookup: () => null, loading: false }),
}));
vi.mock('@/shared/navigation', () => ({
  RecordRef: ({ id }: { id: string }) => <span>job:{id}</span>,
}));
vi.mock('../components/InvoiceApprovalPanel', () => ({
  InvoiceApprovalPanel: () => <div data-testid="approval-panel" />,
}));
vi.mock('../components/FreelancerContractForm', () => ({
  FreelancerContractForm: () => <div data-testid="contract-form" />,
}));
vi.mock('../components/TalentInvoiceForm', () => ({
  TalentInvoiceForm: () => <div data-testid="invoice-form" />,
}));

import { TalentProfileView } from '../components/TalentProfileView';

const NOW = new Date(2026, 11, 14, 10);

function profile(over: Partial<TalentProfile> = {}): TalentProfile {
  return {
    id: 't-1',
    name: 'Joel Ssemwanga',
    type: 'FREELANCER',
    status: 'ACTIVE',
    roles: ['Director of photography'],
    email: 'joel@example.com',
    phone: '+256 700 000001',
    currency: 'UGX',
    dailyRateMinor: 800_000_00,
    subsidiaryOrgId: 'labyrinth',
    bankDetails: { bankName: 'Stanbic', accountNumber: '9030001234567' },
    ...over,
  } as unknown as TalentProfile;
}

const contracts = [
  {
    id: 'c-1',
    talentProfileId: 't-1',
    projectTitle: 'MTN Christmas film',
    status: 'SIGNED',
    startDate: '2026-12-01',
    endDate: '2026-12-20',
    totalFeeMinor: 6_400_000_00,
    currency: 'UGX',
    masterJobId: 'mj-7',
    signedContractStorageRef: 'javascript:alert(1)',
  },
  {
    id: 'c-2',
    talentProfileId: 't-1',
    projectTitle: 'Airtel stills',
    status: 'SIGNED',
    startDate: '2026-10-01',
    endDate: '2026-10-05',
    totalFeeMinor: 1_600_000_00,
    currency: 'UGX',
  },
] as unknown as FreelancerContract[];

const invoices = [
  { id: 'i-1', talentProfileId: 't-1', status: 'SUBMITTED', amountMinor: 3_200_000_00, currency: 'UGX' },
  { id: 'i-2', talentProfileId: 't-1', status: 'APPROVED', amountMinor: 1_600_000_00, currency: 'UGX' },
] as unknown as TalentInvoice[];

function renderView(p: TalentProfile, url = '/talent/t-1', over: Partial<React.ComponentProps<typeof TalentProfileView>> = {}) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <TalentProfileView
        profile={p}
        contracts={contracts}
        invoices={invoices}
        orgId="zeus-group"
        userId="u-1"
        onSaveProfile={vi.fn().mockResolvedValue(undefined)}
        onCreateContract={vi.fn().mockResolvedValue(undefined)}
        onSubmitInvoice={vi.fn().mockResolvedValue(undefined)}
        onInvoicesChanged={vi.fn()}
        now={NOW}
        {...over}
      />
    </MemoryRouter>,
  );
}

describe('TalentProfileView', () => {
  it('shows who they are, the rate, live work and what is waiting on us', () => {
    renderView(profile());
    expect(screen.getByTestId('talent-name').textContent).toBe('Joel Ssemwanga');
    const head = screen.getByTestId('record-header').textContent ?? '';
    expect(head).toContain('Freelancer');
    expect(head).toContain('Labyrinth');
    const facts = screen.getByTestId('record-facts').textContent ?? '';
    expect(facts).toContain('800,000');
    expect(facts).toContain('6,400,000');
    expect(facts).toContain('1,600,000');
    expect(screen.getByTestId('talent-lapsed').textContent).toContain('One signed contract has');
  });

  it('never shows bank details', () => {
    renderView(profile());
    const page = document.body.textContent ?? '';
    expect(page).not.toContain('9030001234567');
    expect(page).not.toContain('Stanbic');
  });

  it('turns new contracts off for a blocked person and says so', () => {
    renderView(profile({ status: 'BLACKLISTED' }));
    expect(screen.getByTestId('talent-blocked').textContent).toContain('Do not book');
    expect((screen.getByTestId('contract-new') as HTMLButtonElement).disabled).toBe(true);
  });

  it('lists contracts on their tab, with the job, and links only an https file', () => {
    renderView(profile(), '/talent/t-1?tab=contracts');
    const list = screen.getByTestId('talent-contracts');
    expect(list.textContent).toContain('MTN Christmas film');
    expect(list.textContent).toContain('job:mj-7');
    expect(list.textContent).toContain('Past end date');
    expect(list.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it('opens the contract form from the header and lands on the contracts tab', () => {
    renderView(profile());
    fireEvent.click(screen.getByTestId('contract-new'));
    expect(screen.getByRole('tab', { name: /Contracts/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('contract-form')).not.toBeNull();
  });

  it('keeps the page when one list fails to load', () => {
    renderView(profile(), '/talent/t-1?tab=contracts', { contracts: [], contractsError: 'Missing or insufficient permissions.' });
    expect(screen.getByRole('alert').textContent).toContain('Contracts could not be loaded');
    expect(screen.getByTestId('talent-name').textContent).toBe('Joel Ssemwanga');
  });
});
