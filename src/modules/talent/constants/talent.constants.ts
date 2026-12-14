/** Labels and tones for the talent vocabulary: one place for the roster, the profile and its tabs. */
import type { RagTone } from '@/shared/components/data-display/RagBadge';
import type { ContractStatus } from '../types/freelancer-contract.types';
import type { TalentInvoiceStatus } from '../types/talent-invoice.types';
import type { TalentStatus, TalentType } from '../types/talent-profile.types';

export const TALENT_TYPE_LABELS: Record<TalentType, string> = {
  STAFF: 'Staff',
  FREELANCER: 'Freelancer',
  INFLUENCER: 'Influencer',
  MODEL: 'Model',
};

export const TALENT_STATUS_LABELS: Record<TalentStatus, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  BLACKLISTED: 'Do not book',
};

export const TALENT_STATUS_TONES: Record<TalentStatus, RagTone> = {
  ACTIVE: 'green',
  INACTIVE: 'na',
  BLACKLISTED: 'red',
};

export const TALENT_STATUSES = Object.keys(TALENT_STATUS_LABELS) as TalentStatus[];

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  DRAFT: 'Draft',
  SIGNED: 'Signed',
  EXPIRED: 'Expired',
};

export const CONTRACT_STATUS_TONES: Record<ContractStatus, RagTone> = {
  DRAFT: 'na',
  SIGNED: 'green',
  EXPIRED: 'red',
};

export const INVOICE_STATUS_LABELS: Record<TalentInvoiceStatus, string> = {
  SUBMITTED: 'Awaiting approval',
  APPROVED: 'Approved, unpaid',
  PAID: 'Paid',
  REJECTED: 'Rejected',
};

export const TALENT_CURRENCIES = ['UGX', 'USD', 'KES', 'EUR', 'GBP'] as const;

/** The brands a roster entry can sit under (canonical ids from src/core/settings/types.ts). */
export const TALENT_BRAND_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'zeus-group', label: 'Zeus Group' },
  { id: 'zeus-the-agency', label: 'Zeus The Agency' },
  { id: 'zeus-digital', label: 'Zeus Digital' },
  { id: 'labyrinth', label: 'Labyrinth' },
  { id: 'odd-gorilla', label: 'Odd Gorilla' },
  { id: 'house-of-zeus', label: 'House of Zeus' },
];

/** A brand's name; an id from before the canonical list reads as itself, humanised. */
export function talentBrandLabel(id: string | null | undefined): string | null {
  if (!id) return null;
  const hit = TALENT_BRAND_OPTIONS.find((b) => b.id === id);
  return hit ? hit.label : id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
