/**
 * The figures on a talent profile, read from its contracts and invoices.
 *
 * Money on talent records is stored in hundredths of the major unit for
 * every currency (the forms multiply by 100, shillings included), which is
 * not the currency's own minor unit; `talentMoney` reads it back the way it
 * was written.
 *
 * Sums are kept per currency: a UGX contract and a USD contract are never
 * added together. The profile shows the dominant currency's figure and says
 * when there are others.
 *
 * Pure: the page passes in the lists and today's date.
 */
import { dominantCurrency, formatMoney } from '@/shared/utils/money';
import type { FreelancerContract } from '../types/freelancer-contract.types';
import type { TalentInvoice } from '../types/talent-invoice.types';

export function talentMoney(hundredths: number | null | undefined, currency: string | null | undefined): string {
  if (typeof hundredths !== 'number' || !Number.isFinite(hundredths)) return '—';
  return formatMoney(hundredths / 100, currency, { fractionDigits: 0 });
}

export interface CurrencyTotal {
  currency: string;
  /** Hundredths of the major unit. */
  amount: number;
}

export interface TalentSummary {
  /** Signed contracts whose dates include today. */
  activeContracts: FreelancerContract[];
  /** Signed contracts whose end date has passed (the status field may still say SIGNED). */
  lapsedContracts: FreelancerContract[];
  draftContracts: FreelancerContract[];
  /** Fee of the active contracts, per currency. */
  activeValue: CurrencyTotal[];
  awaitingApproval: TalentInvoice[];
  /** Approved and not yet paid, per currency: what Zeus owes this person. */
  owed: CurrencyTotal[];
  paid: CurrencyTotal[];
  /** The soonest end date among active contracts (ISO), for "ends in n days". */
  nextContractEnd: string | null;
}

function byCurrency<T>(rows: T[], amountOf: (row: T) => number, currencyOf: (row: T) => string): CurrencyTotal[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const amount = amountOf(row);
    if (!Number.isFinite(amount)) continue;
    const currency = (currencyOf(row) || 'UGX').toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  }
  const lead = dominantCurrency(rows.map((r) => currencyOf(r)));
  return [...totals.entries()]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => (a.currency === lead ? -1 : b.currency === lead ? 1 : a.currency.localeCompare(b.currency)));
}

/** "UGX 1,200,000", with "+ 1 other currency" when the list has more than one. */
export function describeTotals(totals: CurrencyTotal[], empty = '—'): { value: string; hint?: string } {
  if (totals.length === 0) return { value: empty };
  const [first, ...rest] = totals;
  return {
    value: talentMoney(first!.amount, first!.currency),
    hint: rest.length > 0 ? `+ ${rest.map((t) => talentMoney(t.amount, t.currency)).join(', ')}` : undefined,
  };
}

function isoDay(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

export function talentSummary(
  contracts: FreelancerContract[],
  invoices: TalentInvoice[],
  now: Date = new Date(),
): TalentSummary {
  const today = isoDay(now);
  const signed = contracts.filter((c) => c.status === 'SIGNED');
  // Contract dates are ISO days, so they compare as strings.
  const activeContracts = signed.filter((c) => (!c.startDate || c.startDate <= today) && (!c.endDate || c.endDate >= today));
  const lapsedContracts = signed.filter((c) => Boolean(c.endDate) && c.endDate < today);
  const draftContracts = contracts.filter((c) => c.status === 'DRAFT');

  const ends = activeContracts.map((c) => c.endDate).filter(Boolean).sort();

  return {
    activeContracts,
    lapsedContracts,
    draftContracts,
    activeValue: byCurrency(activeContracts, (c) => c.totalFeeMinor, (c) => c.currency),
    awaitingApproval: invoices.filter((i) => i.status === 'SUBMITTED'),
    owed: byCurrency(invoices.filter((i) => i.status === 'APPROVED'), (i) => i.amountMinor, (i) => i.currency),
    paid: byCurrency(invoices.filter((i) => i.status === 'PAID'), (i) => i.amountMinor, (i) => i.currency),
    nextContractEnd: ends[0] ?? null,
  };
}
