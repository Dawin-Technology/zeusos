/**
 * Labels and tones for the lead vocabulary. One place, so the list, the
 * board, the detail page and the activity timeline agree.
 */
import type { RagTone } from '@/shared/components/data-display/RagBadge';
import type { ActivityKind, LeadSource, LeadStage } from '../types/lead.types';

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  PROSPECT: 'Prospect',
  QUALIFIED: 'Qualified',
  PITCH: 'Pitching',
  WON: 'Won',
  LOST: 'Lost',
};

export const LEAD_STAGE_TONES: Record<LeadStage, RagTone> = {
  PROSPECT: 'na',
  QUALIFIED: 'amber',
  PITCH: 'blue',
  WON: 'green',
  LOST: 'red',
};

/** The live pipeline, in order. Lost is an off-ramp, never a step. */
export const LEAD_PIPELINE: LeadStage[] = ['PROSPECT', 'QUALIFIED', 'PITCH', 'WON'];

export const LEAD_STAGE_HINTS: Record<LeadStage, string> = {
  PROSPECT: 'A name worth a conversation',
  QUALIFIED: 'We have spoken and there is a fit',
  PITCH: 'A proposal or pitch is with them',
  WON: 'Signed: becomes a client',
  LOST: 'Declined or gone quiet',
};

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  REFERRAL: 'Referral',
  INBOUND: 'Inbound',
  OUTBOUND: 'Outbound',
  EVENT: 'Event',
  EXISTING_CLIENT: 'Existing client',
  OTHER: 'Other',
};

export const LEAD_SOURCES = Object.keys(LEAD_SOURCE_LABELS) as LeadSource[];

export const LEAD_CURRENCIES = ['UGX', 'USD', 'KES', 'EUR', 'GBP'] as const;

export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  CALL: 'Call',
  EMAIL: 'Email',
  MEETING: 'Meeting',
  NOTE: 'Note',
  STAGE_CHANGE: 'Stage change',
  TASK: 'Task',
};

export const ACTIVITY_KIND_TONES: Record<ActivityKind, RagTone> = {
  CALL: 'blue',
  EMAIL: 'blue',
  MEETING: 'amber',
  NOTE: 'na',
  STAGE_CHANGE: 'green',
  TASK: 'red',
};

/** Why deals are lost: the quick picks on the "Mark lost" dialog. */
export const LEAD_LOST_REASONS = [
  'Price',
  'Chose a competitor',
  'Budget cut',
  'Timing',
  'Went quiet',
  'Not a fit',
] as const;
