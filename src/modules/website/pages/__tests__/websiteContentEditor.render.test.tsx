import '@testing-library/jest-dom/vitest';
/**
 * The editor offers each step to the right person. The server decides; a wrong
 * button here would only earn a refusal, but a missing one strands the content.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WebsiteContentEditorPage from '../WebsiteContentEditorPage';
import type { WebsiteContent, WebsiteContentVersion } from '../../types';

const service = vi.hoisted(() => ({
  item: null as unknown,
  versions: [] as unknown[],
  decideWebsiteContent: vi.fn(async () => ({ status: 'published' })),
  saveWebsiteDraft: vi.fn(async () => ({ contentId: 'c1', versionId: 'v1' })),
  submitWebsiteContent: vi.fn(async () => ({ status: 'submitted' })),
  discardWebsiteDraft: vi.fn(async () => ({ status: 'discarded' })),
  unpublishWebsiteContent: vi.fn(async () => ({ status: 'unpublished' })),
}));

const settings = vi.hoisted(() => ({ approver: null as string | null }));
vi.mock('../../services/websiteContentService', () => ({
  ...service,
  subscribeToWebsitePreview: (onData: (r: unknown) => void) => { onData(null); return () => {}; },
  subscribeToWebsiteItem: (_: string, onData: (r: unknown) => void) => { onData(service.item); return () => {}; },
  subscribeToWebsiteVersions: (_: string, onData: (r: unknown[]) => void) => { onData(service.versions); return () => {}; },
}));
vi.mock('../../services/websiteFormsService', () => ({
  subscribeToWebsiteFormSettings: (onData: (s: unknown) => void) => { onData({ advertApproverUid: settings.approver }); return () => undefined; },
}));
vi.mock('@/shared/hooks', () => ({ useAuth: () => ({ user: { uid: 'me' } }) }));

const figure = { value: '40', label: 'Projects', source: 'ZeusOS', asOf: '2026-10-30' };
const head = (over: Partial<WebsiteContent> = {}) => ({ id: 'c1', type: 'figure', companyId: 'zeus-group', title: 'Projects', status: 'draft', ...over }) as WebsiteContent;
const version = (over: Partial<WebsiteContentVersion> = {}) => ({ id: 'v1', status: 'draft', title: 'Projects', data: figure, createdBy: 'other', updatedBy: 'other', editorUids: ['other'], ...over }) as WebsiteContentVersion;

function open() {
  render(
    <MemoryRouter initialEntries={['/website/c1']}>
      <Routes><Route path="/website/:contentId" element={<WebsiteContentEditorPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe('WebsiteContentEditorPage', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('fills the form from the draft and offers submit once complete', async () => {
    service.item = head();
    service.versions = [version()];
    open();
    await waitFor(() => expect(screen.getByLabelText(/^Title/)).toHaveValue('Projects'));
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeEnabled();
  });

  it('holds submit back and says what is missing', async () => {
    service.item = head();
    service.versions = [version({ data: { value: '40' } })];
    open();
    await screen.findByText(/Still needed:.*Label/);
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  });

  it('lets someone else approve a pending version, and freezes the form', async () => {
    service.item = head({ pendingVersionId: 'v1' });
    service.versions = [version({ status: 'submitted', submittedBy: 'other' })];
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve and publish' }));
    await waitFor(() => expect(service.decideWebsiteContent).toHaveBeenCalledWith('c1', 'v1', 'approve', ''));
    expect(screen.getByLabelText(/^Title/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
  });

  it('will not offer approval to someone who worked on the version', async () => {
    service.item = head({ pendingVersionId: 'v1' });
    service.versions = [version({ status: 'submitted', submittedBy: 'other', editorUids: ['other', 'me'] })];
    open();
    expect(await screen.findByRole('button', { name: 'Approve and publish' })).toBeDisabled();
    screen.getByText(/someone else must approve/);
  });

  it('needs a reason to send back or unpublish', async () => {
    service.item = head({ status: 'published', published: { versionId: 'v0', versionNumber: 1, title: 'P', data: figure } });
    service.versions = [];
    open();
    const unpublish = await screen.findByRole('button', { name: 'Unpublish' });
    expect(unpublish).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Out of date' } });
    fireEvent.click(unpublish);
    await waitFor(() => expect(service.unpublishWebsiteContent).toHaveBeenCalledWith('c1', 'Out of date'));
  });

  it('shows the server refusal instead of swallowing it', async () => {
    service.item = head({ pendingVersionId: 'v1' });
    service.versions = [version({ status: 'submitted', submittedBy: 'other' })];
    service.decideWebsiteContent.mockRejectedValueOnce(new Error('You worked on this version'));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve and publish' }));
    await screen.findByText('You worked on this version');
  });
});
