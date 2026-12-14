/** talentSummary: which contracts are live, and money kept apart by currency. */
import { describe, it, expect } from 'vitest';
import type { FreelancerContract } from '../types/freelancer-contract.types';
import type { TalentInvoice } from '../types/talent-invoice.types';
import { describeTotals, talentMoney, talentSummary } from '../utils/talentSummary';

const NOW = new Date(2026, 11, 14, 10);

const contract = (over: Partial<FreelancerContract>): FreelancerContract =>
  ({
    id: 'c',
    talentProfileId: 't-1',
    projectTitle: 'Shoot',
    status: 'SIGNED',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    totalFeeMinor: 1_000_000_00,
    currency: 'UGX',
    ...over,
  }) as FreelancerContract;

const invoice = (over: Partial<TalentInvoice>): TalentInvoice =>
  ({ id: 'i', talentProfileId: 't-1', status: 'SUBMITTED', amountMinor: 500_000_00, currency: 'UGX', ...over }) as TalentInvoice;

describe('talentSummary', () => {
  it('sorts signed contracts into live and lapsed by today\'s date', () => {
    const s = talentSummary(
      [
        contract({ id: 'live' }),
        contract({ id: 'lapsed', startDate: '2026-10-01', endDate: '2026-11-30' }),
        contract({ id: 'future', startDate: '2027-01-05', endDate: '2027-01-20' }),
        contract({ id: 'draft', status: 'DRAFT' }),
      ],
      [],
      NOW,
    );
    expect(s.activeContracts.map((c) => c.id)).toEqual(['live']);
    expect(s.lapsedContracts.map((c) => c.id)).toEqual(['lapsed']);
    expect(s.draftContracts.map((c) => c.id)).toEqual(['draft']);
    expect(s.nextContractEnd).toBe('2026-12-31');
  });

  it('never adds two currencies together', () => {
    const s = talentSummary(
      [contract({ id: 'a' }), contract({ id: 'b' }), contract({ id: 'c', currency: 'USD', totalFeeMinor: 2_000_00 })],
      [],
      NOW,
    );
    expect(s.activeValue).toEqual([
      { currency: 'UGX', amount: 2_000_000_00 },
      { currency: 'USD', amount: 2_000_00 },
    ]);
    const shown = describeTotals(s.activeValue);
    expect(shown.value).toContain('2,000,000');
    expect(shown.hint).toContain('2,000');
  });

  it('separates invoices waiting on us, owed and paid', () => {
    const s = talentSummary(
      [],
      [
        invoice({ id: 'w' }),
        invoice({ id: 'o', status: 'APPROVED', amountMinor: 300_000_00 }),
        invoice({ id: 'p', status: 'PAID', amountMinor: 700_000_00 }),
        invoice({ id: 'r', status: 'REJECTED' }),
      ],
      NOW,
    );
    expect(s.awaitingApproval.map((i) => i.id)).toEqual(['w']);
    expect(s.owed).toEqual([{ currency: 'UGX', amount: 300_000_00 }]);
    expect(s.paid).toEqual([{ currency: 'UGX', amount: 700_000_00 }]);
  });

  it('says so when there is nothing', () => {
    expect(describeTotals([], 'Nothing')).toEqual({ value: 'Nothing' });
    expect(talentMoney(undefined, 'UGX')).toBe('—');
    expect(talentMoney(150_000_00, 'UGX')).toContain('150,000');
  });
});
