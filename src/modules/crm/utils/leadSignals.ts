/**
 * What a deal needs next, read from the lead itself.
 *
 * The idea is DawinOS's deal workbench (`dealSignals`): a short checklist of
 * facts a deal should carry before it is pitched and closed, a health label
 * derived FROM that checklist (so the badge and the panel can never
 * disagree), and an ordered list of next actions. DawinOS's gates were about
 * quotes, stock and contracts; a ZeusOS lead is lighter, so these are the
 * five things an account manager is asked about a deal: who do we talk to,
 * what is it worth, whose is it, what happens next, and has it been pitched.
 *
 * The checklist is advice. It never blocks a stage move: the service's
 * transition table is the only rule about which stage follows which.
 *
 * Pure: the page passes in the lead and today's date.
 */
import { formatMoney } from '@/shared/utils/money';
import { daysSince, toRecordDate } from '@/shared/components/record-shell/recordDates';
import type { Lead, LeadStage } from '../types/lead.types';

export type LeadGateId = 'contact' | 'value' | 'owner' | 'nextStep' | 'pitched';

export interface LeadGate {
  id: LeadGateId;
  label: string;
  met: boolean;
}

export type LeadActionKind = 'edit' | 'next-step' | 'log' | 'advance' | 'convert' | 'reopen' | 'lost';

export interface LeadAction {
  id: string;
  kind: LeadActionKind;
  verb: string;
  why: string;
  cta: string;
  sev: 'high' | 'med' | 'low';
  /** For `advance` and `reopen`: the stage to move to. */
  stage?: LeadStage;
}

export type LeadHealthTone = 'green' | 'amber' | 'red' | 'na';

export interface LeadSignals {
  gates: LeadGate[];
  openGates: LeadGate[];
  health: { label: string; tone: LeadHealthTone };
  actions: LeadAction[];
  /** Estimated value × probability, in the lead's stored units. Null without a value. */
  weightedMinor: number | null;
  /** The probability used: the lead's own, or the stage's default. */
  probability: number;
  /** Days since the last logged activity (or since creation). Null when neither date reads. */
  quietDays: number | null;
  /** Days the next step is overdue; 0 or less when it is not. Null without a dated next step. */
  overdueDays: number | null;
  isOpen: boolean;
}

/** A lead goes stale after this many days without a logged activity. */
export const LEAD_STALE_DAYS = 14;

/** Used when the lead carries no probability of its own. */
export const STAGE_DEFAULT_PROBABILITY: Record<LeadStage, number> = {
  PROSPECT: 0.1,
  QUALIFIED: 0.3,
  PITCH: 0.6,
  WON: 1,
  LOST: 0,
};

/**
 * Lead money is stored in hundredths of the major unit for every currency
 * (the create form multiplies by 100, shillings included), which is NOT the
 * currency's own minor unit. Read it back the same way it was written.
 */
export function leadMoney(hundredths: number | null | undefined, currency: string | null | undefined): string {
  if (typeof hundredths !== 'number' || !Number.isFinite(hundredths)) return '—';
  return formatMoney(hundredths / 100, currency, { fractionDigits: 0 });
}

function hasValue(lead: Lead): boolean {
  return typeof lead.estimatedValueMinor === 'number' && Number.isFinite(lead.estimatedValueMinor) && lead.estimatedValueMinor > 0;
}

function hasContact(lead: Lead): boolean {
  return Boolean(lead.contactName?.trim() && (lead.contactEmail?.trim() || lead.contactPhone?.trim()));
}

export function leadSignals(lead: Lead, now: Date = new Date()): LeadSignals {
  const isWon = lead.stage === 'WON';
  const isLost = lead.stage === 'LOST';
  const isOpen = !isWon && !isLost;

  const probability =
    typeof lead.probability === 'number' && lead.probability >= 0 && lead.probability <= 1
      ? lead.probability
      : STAGE_DEFAULT_PROBABILITY[lead.stage] ?? 0;
  const weightedMinor = hasValue(lead) ? Math.round((lead.estimatedValueMinor as number) * (isWon ? 1 : isLost ? 0 : probability)) : null;

  const hasNextStep = Boolean(lead.nextActionLabel?.trim());
  const gates: LeadGate[] = [
    { id: 'contact', label: 'A named contact we can reach', met: hasContact(lead) },
    { id: 'value', label: 'An estimated value', met: hasValue(lead) },
    { id: 'owner', label: 'An owner', met: Boolean(lead.ownerUserId) },
    { id: 'nextStep', label: 'A dated next step', met: isOpen ? hasNextStep && Boolean(lead.nextActionDate) : true },
    { id: 'pitched', label: 'A pitch in front of them', met: lead.stage === 'PITCH' || isWon },
  ];
  const openGates = gates.filter((g) => !g.met);

  const quietDays = daysSince(toRecordDate(lead.lastActivityAt) ?? toRecordDate(lead.createdAt), now);
  const dueIn = lead.nextActionDate ? daysSince(lead.nextActionDate, now) : null;
  const overdueDays = dueIn;
  const overdue = isOpen && hasNextStep && typeof dueIn === 'number' && dueIn > 0;
  const stale = isOpen && typeof quietDays === 'number' && quietDays >= LEAD_STALE_DAYS;

  const actions: LeadAction[] = [];

  if (isWon) {
    if (!lead.convertedClientId) {
      actions.push({
        id: 'convert',
        kind: 'convert',
        verb: 'Create the client',
        why: 'The deal is won. Contracts, jobs and invoices hang off a client record.',
        cta: 'Create client',
        sev: 'high',
      });
    }
  } else if (isLost) {
    if (!lead.lostReason?.trim()) {
      actions.push({
        id: 'lost-reason',
        kind: 'edit',
        verb: 'Record why it was lost',
        why: 'A lost deal with no reason teaches nobody anything.',
        cta: 'Edit',
        sev: 'med',
      });
    }
  } else {
    if (overdue) {
      actions.push({
        id: 'overdue',
        kind: 'log',
        verb: `Follow up: ${lead.nextActionLabel!.trim()}`,
        why: `Due ${dueIn === 1 ? 'yesterday' : `${dueIn} days ago`}. Log what happened, then set the next step.`,
        cta: 'Log activity',
        sev: 'high',
      });
    }
    if (!hasNextStep || !lead.nextActionDate) {
      actions.push({
        id: 'next-step',
        kind: 'next-step',
        verb: hasNextStep ? 'Put a date on the next step' : 'Set the next step',
        why: 'A deal with no next step is a deal nobody is working.',
        cta: 'Set next step',
        sev: 'med',
      });
    }
    if (stale && !overdue) {
      actions.push({
        id: 'stale',
        kind: 'log',
        verb: 'Get back in touch',
        why: `Nothing logged for ${quietDays} days.`,
        cta: 'Log activity',
        sev: (quietDays as number) >= LEAD_STALE_DAYS * 2 ? 'high' : 'med',
      });
    }
    if (!hasContact(lead)) {
      actions.push({
        id: 'contact',
        kind: 'edit',
        verb: 'Add a contact',
        why: 'A name and a way to reach them.',
        cta: 'Edit deal',
        sev: 'med',
      });
    }
    if (!hasValue(lead)) {
      actions.push({
        id: 'value',
        kind: 'edit',
        verb: 'Estimate the value',
        why: 'Without it the deal is missing from the weighted pipeline.',
        cta: 'Edit deal',
        sev: 'med',
      });
    }
    if (!lead.ownerUserId) {
      actions.push({
        id: 'owner',
        kind: 'edit',
        verb: 'Assign an owner',
        why: 'Somebody has to be the one who follows up.',
        cta: 'Edit deal',
        sev: 'med',
      });
    }
    if (lead.stage === 'PROSPECT' && hasContact(lead)) {
      actions.push({
        id: 'advance-qualified',
        kind: 'advance',
        stage: 'QUALIFIED',
        verb: 'Qualify the lead',
        why: 'Once you have spoken and there is a fit, move it on.',
        cta: 'Move to Qualified',
        sev: 'low',
      });
    } else if (lead.stage === 'QUALIFIED' && hasValue(lead)) {
      actions.push({
        id: 'advance-pitch',
        kind: 'advance',
        stage: 'PITCH',
        verb: 'Get a pitch in front of them',
        why: 'It is qualified and valued. Move it on when the proposal goes out.',
        cta: 'Move to Pitching',
        sev: 'low',
      });
    } else if (lead.stage === 'PITCH' && openGates.length === 0) {
      actions.push({
        id: 'advance-won',
        kind: 'advance',
        stage: 'WON',
        verb: 'Record the outcome',
        why: 'The pitch is with them and nothing else is open.',
        cta: 'Mark won',
        sev: 'low',
      });
    }
  }

  let health: LeadSignals['health'];
  if (isWon) health = lead.convertedClientId ? { label: 'Won', tone: 'green' } : { label: 'Won, not handed over', tone: 'amber' };
  else if (isLost) health = { label: 'Lost', tone: 'na' };
  else if (actions.some((a) => a.sev === 'high')) health = { label: 'At risk', tone: 'red' };
  else if (actions.some((a) => a.sev === 'med')) health = { label: 'Needs attention', tone: 'amber' };
  else health = { label: 'Healthy', tone: 'green' };

  return { gates, openGates, health, actions, weightedMinor, probability, quietDays, overdueDays, isOpen };
}
