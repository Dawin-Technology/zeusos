/**
 * leadSignals: the checklist, the health label derived from it, and the
 * ordered next actions. The badge and the panel read the same result, so
 * these pin both.
 */
import { describe, it, expect } from 'vitest';
import type { Lead } from '../types/lead.types';
import { LEAD_STALE_DAYS, leadMoney, leadSignals } from '../utils/leadSignals';

const NOW = new Date(2026, 11, 14, 10);

function lead(over: Partial<Lead> = {}): Lead {
  return {
    id: 'lead-1',
    name: 'Stanbic rebrand',
    source: 'REFERRAL',
    stage: 'QUALIFIED',
    currency: 'UGX',
    orgId: 'zeus-group',
    contactName: 'Amina Nansubuga',
    contactEmail: 'amina@example.com',
    estimatedValueMinor: 120_000_000_00,
    ownerUserId: 'u-1',
    nextActionLabel: 'Send the proposal',
    nextActionDate: '2026-12-18',
    lastActivityAt: new Date(2026, 11, 12).toISOString(),
    createdAt: new Date(2026, 10, 1).toISOString(),
    ...over,
  } as Lead;
}

const ids = (l: Lead) => leadSignals(l, NOW).actions.map((a) => a.id);

describe('leadSignals', () => {
  it('reads a complete qualified deal as healthy with one low nudge to pitch', () => {
    const s = leadSignals(lead(), NOW);
    expect(s.health).toEqual({ label: 'Healthy', tone: 'green' });
    expect(s.actions.map((a) => a.id)).toEqual(['advance-pitch']);
    expect(s.actions[0]).toMatchObject({ kind: 'advance', stage: 'PITCH', sev: 'low' });
    expect(s.openGates.map((g) => g.id)).toEqual(['pitched']);
  });

  it('puts an overdue next step first and calls the deal at risk', () => {
    const s = leadSignals(lead({ nextActionDate: '2026-12-10' }), NOW);
    expect(s.actions[0]).toMatchObject({ id: 'overdue', kind: 'log', sev: 'high' });
    expect(s.actions[0]!.verb).toContain('Send the proposal');
    expect(s.health.label).toBe('At risk');
    expect(s.overdueDays).toBe(4);
  });

  it('asks for a next step, a contact, a value and an owner when they are missing', () => {
    const l = lead({
      stage: 'PROSPECT',
      contactName: undefined,
      contactEmail: undefined,
      estimatedValueMinor: undefined,
      ownerUserId: undefined,
      nextActionLabel: undefined,
      nextActionDate: undefined,
    });
    expect(ids(l)).toEqual(['next-step', 'contact', 'value', 'owner']);
    expect(leadSignals(l, NOW).health).toEqual({ label: 'Needs attention', tone: 'amber' });
    expect(leadSignals(l, NOW).weightedMinor).toBeNull();
  });

  it('flags a quiet deal, and harder once it has been twice as long', () => {
    const quiet = (days: number) => lead({ lastActivityAt: new Date(2026, 11, 14 - days).toISOString() });
    expect(ids(quiet(LEAD_STALE_DAYS - 1))).not.toContain('stale');
    const stale = leadSignals(quiet(LEAD_STALE_DAYS), NOW).actions.find((a) => a.id === 'stale');
    expect(stale?.sev).toBe('med');
    const cold = leadSignals(quiet(LEAD_STALE_DAYS * 2), NOW).actions.find((a) => a.id === 'stale');
    expect(cold?.sev).toBe('high');
  });

  it('does not say both "overdue" and "stale" about the same silence', () => {
    const l = lead({ nextActionDate: '2026-11-01', lastActivityAt: new Date(2026, 9, 1).toISOString() });
    expect(ids(l)).toContain('overdue');
    expect(ids(l)).not.toContain('stale');
  });

  it('weights the value by the deal\'s own probability, else the stage default', () => {
    expect(leadSignals(lead({ probability: 0.5 }), NOW).weightedMinor).toBe(60_000_000_00);
    expect(leadSignals(lead({ probability: undefined }), NOW).probability).toBe(0.3);
    expect(leadSignals(lead({ stage: 'WON', probability: 0.2 }), NOW).weightedMinor).toBe(120_000_000_00);
    expect(leadSignals(lead({ stage: 'LOST' }), NOW).weightedMinor).toBe(0);
  });

  it('offers "Mark won" from Pitching only when nothing else is open', () => {
    expect(ids(lead({ stage: 'PITCH' }))).toEqual(['advance-won']);
    expect(ids(lead({ stage: 'PITCH', ownerUserId: undefined }))).toEqual(['owner']);
  });

  it('sends a won deal to the client record until it has one', () => {
    const won = leadSignals(lead({ stage: 'WON' }), NOW);
    expect(won.actions.map((a) => a.id)).toEqual(['convert']);
    expect(won.health).toEqual({ label: 'Won, not handed over', tone: 'amber' });
    const handed = leadSignals(lead({ stage: 'WON', convertedClientId: 'c-1' }), NOW);
    expect(handed.actions).toEqual([]);
    expect(handed.health).toEqual({ label: 'Won', tone: 'green' });
  });

  it('asks a lost deal only for its reason', () => {
    expect(ids(lead({ stage: 'LOST' }))).toEqual(['lost-reason']);
    expect(ids(lead({ stage: 'LOST', lostReason: 'Price' }))).toEqual([]);
    expect(leadSignals(lead({ stage: 'LOST' }), NOW).isOpen).toBe(false);
  });
});

describe('leadMoney', () => {
  it('reads lead money as hundredths of the major unit, shillings included', () => {
    expect(leadMoney(120_000_000_00, 'UGX')).toContain('120,000,000');
    expect(leadMoney(5_000_00, 'USD')).toContain('5,000');
    expect(leadMoney(undefined, 'UGX')).toBe('—');
  });
});
