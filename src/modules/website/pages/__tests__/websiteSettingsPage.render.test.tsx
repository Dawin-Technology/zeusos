import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import WebsiteSettingsPage from '../WebsiteSettingsPage';

let publishStatus: unknown = null;

vi.mock('../../services/websiteContentService', () => ({
  subscribeToWebsiteContent: (onData: (rows: unknown[]) => void) => {
    onData([
      { id: 'a', type: 'settings', title: 'Registered address', companyId: 'zeus-group' },
      { id: 'b', type: 'page', title: 'Home', companyId: 'zeus-group' },
    ]);
    return () => undefined;
  },
  subscribeToWebsitePublishStatus: (onData: (status: unknown) => void) => {
    onData(publishStatus);
    return () => undefined;
  },
  publishWebsiteNow: vi.fn(),
}));

vi.mock('../../services/websiteFormsService', () => ({
  subscribeToWebsiteFormSettings: (onData: (settings: unknown) => void) => {
    onData({ triageOwner: { uid: 'u1', name: 'Tess' } });
    return () => undefined;
  },
  saveWebsiteFormSettings: vi.fn(),
}));

vi.mock('@/shared/people', () => ({
  EmployeePicker: ({ label, value }: { label: string; value?: string }) => <p>{label}: {value}</p>,
}));

describe('WebsiteSettingsPage', () => {
  it('names who takes website enquiries', () => {
    render(<MemoryRouter><WebsiteSettingsPage /></MemoryRouter>);
    expect(screen.getByText('Triage owner for website enquiries: u1')).toBeInTheDocument();
  });

  it('lists only site details and says who edits', () => {
    render(<MemoryRouter><WebsiteSettingsPage /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Registered address' })).toHaveAttribute('href', '/website/a');
    expect(screen.queryByRole('link', { name: 'Home' })).toBeNull();
    expect(screen.getByRole('link', { name: /Add a detail/ })).toHaveAttribute('href', '/website/new?type=settings');
    expect(screen.getByText(/Nobody can approve a version they worked on/)).toBeInTheDocument();
  });

  it('says a failed update left the live site unchanged, and blocks a second build while one runs', () => {
    publishStatus = { state: 'idle', lastSuccessAtMs: 1, lastResult: { status: 'FAILURE', message: 'Build step 3 failed', logUrl: 'https://log', finishedAtMs: 2 } };
    const { unmount } = render(<MemoryRouter><WebsiteSettingsPage /></MemoryRouter>);
    expect(screen.getByText(/The live site is unchanged/)).toBeInTheDocument();
    expect(screen.getByText('Build step 3 failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeEnabled();
    unmount();

    publishStatus = { state: 'running', startedAtMs: 1 };
    render(<MemoryRouter><WebsiteSettingsPage /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeDisabled();
    expect(screen.getByText(/Publishing now/)).toBeInTheDocument();
  });
});
