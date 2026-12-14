/**
 * LeadDetailView render tests. The deal page needs a signed-in parent-org
 * session, so it cannot be opened with data under the dev bypass; these are
 * the substitute. They pin what the page offers at each stage and that the
 * acts carry what the person chose.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Lead, LeadActivity, LeadStage } from '../types/lead.types';

vi.mock('@/shared/people', () => ({
  PersonName: ({ id }: { id?: string }) => <span>{id === 'u-1' ? 'Grace Achieng' : 'Unknown user'}</span>,
  EmployeePicker: () => <input aria-label="Owner" />,
  usePeopleDirectory: () => ({ nameOf: (id: string) => id, lookup: () => null, loading: false }),
}));
vi.mock('@/shared/navigation', () => ({
  RecordRef: ({ id }: { id: string }) => <span>{id}</span>,
}));

import { LeadDetailView } from '../components/LeadDetailView';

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
    probability: 0.5,
    ownerUserId: 'u-1',
    nextActionLabel: 'Send the proposal',
    nextActionDate: '2026-12-18',
    lastActivityAt: new Date(2026, 11, 12).toISOString(),
    createdAt: new Date(2026, 10, 1).toISOString(),
    ...over,
  } as Lead;
}

function renderView(l: Lead, nextStages: LeadStage[], over: Partial<React.ComponentProps<typeof LeadDetailView>> = {}, url = '/crm/lead-1') {
  const props = {
    lead: l,
    activities: [] as LeadActivity[],
    nextStages,
    onChangeStage: vi.fn().mockResolvedValue(undefined),
    onSave: vi.fn().mockResolvedValue(undefined),
    onLogActivity: vi.fn().mockResolvedValue(undefined),
    now: NOW,
    ...over,
  };
  render(
    <MemoryRouter initialEntries={[url]}>
      <LeadDetailView {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('LeadDetailView', () => {
  it('shows the deal, its owner by name, its value and the weighted value', () => {
    renderView(lead(), ['PITCH', 'PROSPECT', 'LOST']);
    expect(screen.getByTestId('lead-name').textContent).toBe('Stanbic rebrand');
    const head = screen.getByTestId('record-header').textContent ?? '';
    expect(head).toContain('Grace Achieng');
    expect(head).not.toContain('u-1');
    const facts = screen.getByTestId('record-facts').textContent ?? '';
    expect(facts).toContain('120,000,000');
    expect(facts).toContain('60,000,000');
    expect(facts).toContain('50% likely');
  });

  it('offers the forward stage and Mark lost, and moves on a click', async () => {
    const props = renderView(lead(), ['PITCH', 'PROSPECT', 'LOST']);
    const actions = screen.getByTestId('stage-actions');
    const forward = actions.querySelector('[data-stage="PITCH"]') as HTMLButtonElement;
    expect(forward.textContent).toContain('Move to');
    expect(screen.queryByTestId('lead-mark-won')).toBeNull();
    fireEvent.click(forward);
    await waitFor(() => expect(props.onChangeStage).toHaveBeenCalledWith('PITCH'));
  });

  it('shows the sentence when a stage move is refused', async () => {
    renderView(lead({ stage: 'PITCH' }), ['WON', 'LOST', 'QUALIFIED'], {
      onChangeStage: vi.fn().mockRejectedValue(new Error('Only the parent org can move a deal.')),
    });
    fireEvent.click(screen.getByTestId('lead-mark-won'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Only the parent org can move a deal.'));
  });

  it('asks why before marking a deal lost, and sends the reason', async () => {
    const props = renderView(lead(), ['PITCH', 'PROSPECT', 'LOST']);
    fireEvent.click(screen.getByTestId('lead-mark-lost'));
    expect(props.onChangeStage).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Price' }));
    fireEvent.change(screen.getByTestId('lead-lost-note'), { target: { value: 'Undercut by 20%' } });
    fireEvent.click(screen.getByTestId('lead-lost-confirm'));
    await waitFor(() => expect(props.onChangeStage).toHaveBeenCalledTimes(1));
    const [stage, options] = (props.onChangeStage as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(stage).toBe('LOST');
    expect(options.lostReason).toContain('Price');
    expect(options.lostReason).toContain('Undercut by 20%');
  });

  it('refuses a lost deal with no reason at all', async () => {
    const props = renderView(lead(), ['LOST']);
    fireEvent.click(screen.getByTestId('lead-mark-lost'));
    fireEvent.click(await screen.findByTestId('lead-lost-confirm'));
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(props.onChangeStage).not.toHaveBeenCalled();
  });

  it('sends a won deal to the client form, carrying the deal', () => {
    renderView(lead({ stage: 'WON' }), []);
    expect(screen.getByTestId('convert-to-client').getAttribute('href')).toBe('/clients/new?fromLead=lead-1');
    expect(screen.getByTestId('next-actions').textContent).toContain('Create the client');
    expect(screen.queryByTestId('lead-mark-lost')).toBeNull();
  });

  it('links a handed-over deal to its client instead', () => {
    renderView(lead({ stage: 'WON', convertedClientId: 'client-9' }), []);
    expect(screen.queryByTestId('convert-to-client')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open client' }).getAttribute('href')).toBe('/clients/client-9');
    expect(screen.getByTestId('next-actions').getAttribute('data-clear')).toBe('true');
  });

  it('offers only Reopen on a lost deal', () => {
    renderView(lead({ stage: 'LOST', lostReason: 'Price' }), ['PROSPECT']);
    const actions = screen.getByTestId('stage-actions');
    const toProspect = actions.querySelectorAll('[data-stage="PROSPECT"]');
    expect(toProspect.length).toBe(1);
    expect(toProspect[0]!.textContent).toContain('Reopen');
    expect(screen.queryByTestId('lead-mark-won')).toBeNull();
    expect(screen.getByTestId('record-lifecycle').querySelector('[data-state="off"]')).not.toBeNull();
  });

  it('saves the next step from the panel\'s own action', async () => {
    const props = renderView(lead({ nextActionLabel: undefined, nextActionDate: undefined }), ['PITCH', 'LOST']);
    fireEvent.click(screen.getByRole('button', { name: /Set next step/ }));
    fireEvent.change(screen.getByTestId('next-action-input'), { target: { value: 'Call Amina' } });
    fireEvent.submit(screen.getByTestId('next-action-input').closest('form')!);
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ nextActionLabel: 'Call Amina' })));
  });

  it('opens the section named in the URL', () => {
    renderView(lead(), ['PITCH', 'LOST'], {}, '/crm/lead-1?tab=activity');
    expect(screen.getByRole('tab', { name: /Activity/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('log-activity-form')).not.toBeNull();
  });
});
