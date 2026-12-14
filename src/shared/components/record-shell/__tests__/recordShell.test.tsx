/**
 * Record shell: the dates never invent "today", the tab lives in the URL,
 * the stage bar marks where a record is, and the states say which of
 * "missing" and "failed" happened.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  NextActionsPanel,
  RecordFacts,
  RecordHeader,
  RecordLifecycle,
  RecordTabPanel,
  RecordTabs,
  RecordUnavailable,
  daysSince,
  formatRecordDate,
  formatRelativeDays,
  formatTenure,
  recordInitials,
  resolveRecordTab,
  toRecordDate,
  useRecordTab,
  type RecordTab,
} from '..';

describe('recordDates', () => {
  it('reads a missing date as null, never as today', () => {
    expect(toRecordDate(null)).toBeNull();
    expect(toRecordDate(undefined)).toBeNull();
    expect(toRecordDate('')).toBeNull();
    expect(toRecordDate('not a date')).toBeNull();
    expect(formatRecordDate(null)).toBe('—');
  });

  it('reads Firestore timestamps, seconds objects, ISO days and Dates', () => {
    const d = new Date(2026, 11, 14);
    expect(toRecordDate({ toDate: () => d })?.getTime()).toBe(d.getTime());
    expect(toRecordDate({ seconds: d.getTime() / 1000 })?.getTime()).toBe(d.getTime());
    expect(formatRecordDate('2026-12-14T12:00:00')).toBe('14 Dec 2026');
    expect(formatRecordDate(d)).toBe('14 Dec 2026');
  });

  it('counts days and says them in words', () => {
    const now = new Date(2026, 11, 14, 10);
    expect(daysSince('2026-12-14T12:00:00', now)).toBe(0);
    expect(daysSince('2026-12-10T12:00:00', now)).toBe(4);
    expect(formatRelativeDays('2026-12-14T12:00:00', now)).toBe('today');
    expect(formatRelativeDays('2026-12-13T12:00:00', now)).toBe('yesterday');
    expect(formatRelativeDays('2026-12-15T12:00:00', now)).toBe('tomorrow');
    expect(formatRelativeDays('2026-12-04T12:00:00', now)).toBe('10 days ago');
    expect(formatRelativeDays('2026-12-20T12:00:00', now)).toBe('in 6 days');
    expect(formatRelativeDays(null, now)).toBe('—');
  });

  it('gives tenure in years and months, and nothing without a start', () => {
    expect(formatTenure(new Date(2024, 5, 1), new Date(2026, 11, 14))).toBe('2 years, 6 months');
    expect(formatTenure(new Date(2026, 10, 30), new Date(2026, 11, 14))).toBe('Under a month');
    expect(formatTenure(new Date(2025, 11, 14), new Date(2026, 11, 14))).toBe('1 year');
    expect(formatTenure(null, new Date(2026, 11, 14))).toBeNull();
    expect(formatTenure(new Date(2027, 0, 1), new Date(2026, 11, 14))).toBeNull();
  });

  it('makes initials', () => {
    expect(recordInitials('Brian Okello')).toBe('BO');
    expect(recordInitials('Stanbic')).toBe('ST');
    expect(recordInitials('  ')).toBe('?');
  });
});

const TABS: RecordTab<'overview' | 'activity' | 'handover'>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity', count: 3 },
  { id: 'handover', label: 'Handover' },
];

function TabHarness() {
  const [tab, setTab] = useRecordTab(TABS);
  const location = useLocation();
  return (
    <>
      <RecordTabs tabs={TABS} current={tab} onChange={setTab} />
      <RecordTabPanel id="overview" current={tab}>overview body</RecordTabPanel>
      <RecordTabPanel id="activity" current={tab}>activity body</RecordTabPanel>
      <p data-testid="search">{location.search}</p>
    </>
  );
}

describe('RecordTabs', () => {
  it('falls back to the first tab for an unknown name', () => {
    expect(resolveRecordTab(TABS, 'activity')).toBe('activity');
    expect(resolveRecordTab(TABS, 'payroll')).toBe('overview');
    expect(resolveRecordTab(TABS, null)).toBe('overview');
  });

  it('opens the tab named in the URL and mounts only that body', () => {
    render(
      <MemoryRouter initialEntries={['/x?tab=activity&keep=1']}>
        <TabHarness />
      </MemoryRouter>,
    );
    expect(screen.getByRole('tab', { name: /Activity/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText('activity body')).not.toBeNull();
    expect(screen.queryByText('overview body')).toBeNull();
  });

  it('writes the choice to the URL, keeps other params, and clears it for the first tab', () => {
    render(
      <MemoryRouter initialEntries={['/x?keep=1']}>
        <TabHarness />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Activity/ }));
    expect(screen.getByTestId('search').textContent).toBe('?keep=1&tab=activity');
    fireEvent.click(screen.getByRole('tab', { name: /Overview/ }));
    expect(screen.getByTestId('search').textContent).toBe('?keep=1');
  });

  it('moves with the arrow keys', () => {
    render(
      <MemoryRouter initialEntries={['/x']}>
        <TabHarness />
      </MemoryRouter>,
    );
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: /Activity/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'End' });
    expect(screen.getByRole('tab', { name: /Handover/ }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('record pieces', () => {
  it('draws a header with an h2, the meta that is present, and the actions', () => {
    render(
      <MemoryRouter>
        <RecordHeader
          back={{ to: '/crm', label: 'Pipeline' }}
          title="Stanbic rebrand"
          titleTestId="t"
          meta={['Referral', null, '', 'UGX']}
          actions={<button type="button">Edit</button>}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Stanbic rebrand' })).toBeDefined();
    expect(screen.getByRole('link', { name: /Pipeline/ }).getAttribute('href')).toBe('/crm');
    expect(screen.getByTestId('record-header').textContent).toContain('Referral');
    expect(screen.getByTestId('record-header').textContent).toContain('UGX');
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDefined();
  });

  it('draws nothing for an empty facts strip', () => {
    const { container } = render(<RecordFacts facts={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('marks done, current and to-do steps on the stage bar', () => {
    render(
      <RecordLifecycle
        steps={[
          { id: 'a', label: 'Prospect' },
          { id: 'b', label: 'Qualified' },
          { id: 'c', label: 'Pitching' },
        ]}
        currentIndex={1}
      />,
    );
    const states = [...screen.getByTestId('record-lifecycle').querySelectorAll('[data-state]')].map((el) =>
      el.getAttribute('data-state'),
    );
    expect(states).toEqual(['done', 'current', 'todo']);
  });

  it('runs a next action and says so when nothing is open', () => {
    const onAct = vi.fn();
    const { rerender } = render(
      <NextActionsPanel
        kicker="Needs attention"
        actions={[{ id: 'value', verb: 'Estimate the value', why: 'Missing from the pipeline.', cta: 'Edit deal', sev: 'med' }]}
        onRun={onAct}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Edit deal/ }));
    expect(onAct).toHaveBeenCalledWith(expect.objectContaining({ id: 'value' }));
    rerender(<NextActionsPanel kicker="Healthy" actions={[]} onRun={onAct} clearTitle="Nothing is waiting" />);
    expect(screen.getByText('Nothing is waiting')).toBeDefined();
  });

  it('tells a missing record from a failed read', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <RecordUnavailable kind="missing" noun="deal" back={{ to: '/crm', label: 'Pipeline' }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('record-missing').textContent).toContain('This deal does not exist');
    rerender(
      <MemoryRouter>
        <RecordUnavailable kind="error" noun="deal" detail="Missing or insufficient permissions." back={{ to: '/crm', label: 'Pipeline' }} onRetry={onRetry} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
    expect(screen.getByRole('alert').textContent).toContain('Missing or insufficient permissions.');
    fireEvent.click(screen.getByRole('button', { name: /again/i }));
    expect(onRetry).toHaveBeenCalled();
  });
});
