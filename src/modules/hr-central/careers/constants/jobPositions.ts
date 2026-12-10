import type { AdvertState, JobPositionStatus } from '../services/jobPositionService';

/** The companies a position can belong to: the group and its five brands (COMPANY_CODES in functions/src/hr-central/lib/jobPositionPlan.js). */
export const JOB_COMPANY_LABELS: Record<string, string> = {
  'zeus-group': 'Zeus Group',
  'zeus-the-agency': 'Zeus The Agency',
  'zeus-digital': 'Zeus Digital',
  labyrinth: 'Labyrinth',
  'odd-gorilla': 'Odd Gorilla',
  'house-of-zeus': 'House of Zeus',
};

export const STATUS_LABELS: Record<JobPositionStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  closed: 'Closed',
  filled: 'Filled',
};

export const ADVERT_LABELS: Record<AdvertState, string> = {
  none: 'Not posted',
  pending: 'Awaiting approval',
  live: 'Live',
  live_change_pending: 'Live, change awaiting approval',
};
