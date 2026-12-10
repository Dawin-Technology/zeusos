import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import WebsitePageEditorPage from '../WebsitePageEditorPage';
import { addableTypes, missingInSections, moveSection, newSection, startingSections } from '../../utils/pageSections';

const data = vi.hoisted(() => ({ items: [] as unknown[], versions: [] as unknown[] }));

const settings = vi.hoisted(() => ({ approver: null as string | null }));
vi.mock('../../services/websiteContentService', () => ({
  subscribeToWebsiteContent: (onData: (r: unknown[]) => void) => { onData(data.items); return () => {}; },
  subscribeToWebsiteVersions: (_: string, onData: (r: unknown[]) => void) => { onData(data.versions); return () => {}; },
  subscribeToWebsitePreview: (onData: (r: unknown) => void) => { onData(null); return () => {}; },
  saveWebsiteDraft: vi.fn(),
  submitWebsiteContent: vi.fn(),
  discardWebsiteDraft: vi.fn(),
  decideWebsiteContent: vi.fn(),
  previewWebsiteDraft: vi.fn(),
}));
vi.mock('../../services/websiteFormsService', () => ({
  subscribeToWebsiteFormSettings: (onData: (s: unknown) => void) => { onData({ advertApproverUid: settings.approver }); return () => undefined; },
}));
vi.mock('@/shared/hooks', () => ({ useAuth: () => ({ user: { uid: 'me' } }) }));

const show = (page: string) =>
  render(
    <MemoryRouter initialEntries={[`/website/pages/${page}`]}>
      <Routes><Route path="/website/pages/:pageKey" element={<WebsitePageEditorPage />} /></Routes>
    </MemoryRouter>,
  );
const head = { id: 'page--contact', type: 'template', companyId: 'zeus-group', title: 'Contact', status: 'draft' };
const version = (over: object) => ({ id: 'v1', status: 'draft', title: 'Contact', createdBy: 'other', updatedBy: 'other', data: { pageKey: 'contact', sections: [{ id: 'form', type: 'contact_form', settings: { title: 'Hello' } }] }, ...over });

describe('page sections', () => {
  it('offers only types made for this page, once unless repeatable', () => {
    expect(addableTypes('contact', startingSections('contact'))).toEqual([]);
    expect(addableTypes('home', [])).toContain('hero');
    expect(addableTypes('home', [{ id: 'hero', type: 'hero', settings: {} }])).not.toContain('hero');
    const people = { id: 'people', type: 'people', settings: {} };
    expect(addableTypes('about', [people])).toContain('people');
  });

  it('gives a repeated section its own id', () => {
    expect(newSection('people', [{ id: 'people', type: 'people', settings: {} }]).id).toBe('people-2');
  });

  it('moves a section', () => {
    const list = ['a', 'b', 'c'].map((id) => ({ id, type: 'closing', settings: {} }));
    expect(moveSection(list, 'c', 'a').map((s) => s.id)).toEqual(['c', 'a', 'b']);
  });

  it('names what is missing', () => {
    expect(missingInSections([{ id: 'h', type: 'hero', settings: {} }]).join()).toMatch(/Headline, line 1.*at least 1/);
  });
});

describe('WebsitePageEditorPage', () => {
  beforeEach(() => {
    data.items = [];
    data.versions = [];
  });

  it('a page with no layout starts with what it cannot go without', () => {
    show('contact');
    expect(screen.getByRole('button', { name: 'Enquiry form' })).toBeInTheDocument();
    expect(screen.getByText('Default wording is live')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove Enquiry form/ })).toBeNull();
  });

  it('fills the form from the draft', () => {
    data.items = [head];
    data.versions = [version({})];
    show('contact');
    expect(screen.getByDisplayValue('Hello')).toBeInTheDocument();
  });

  it('edits the selected section in the settings rail', () => {
    data.items = [head];
    data.versions = [version({ data: { pageKey: 'contact', sections: [{ id: 'form', type: 'contact_form', settings: { title: 'Hello' } }] } })];
    show('contact');
    const settingsRail = screen.getByLabelText('Section settings');
    fireEvent.change(within(settingsRail).getByDisplayValue('Hello'), { target: { value: 'Say hello' } });
    expect(within(settingsRail).getByDisplayValue('Say hello')).toBeInTheDocument();
  });

  it('freezes a pending version and lets someone else approve it', () => {
    data.items = [{ ...head, pendingVersionId: 'v1' }];
    data.versions = [version({ status: 'submitted' })];
    show('contact');
    expect(screen.getAllByText('Awaiting approval').length).toBeGreaterThan(0);
    expect(screen.getByDisplayValue('Hello')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Approve and publish' })).toBeEnabled();
  });

  it('will not offer approval to someone who worked on the version', () => {
    data.items = [{ ...head, pendingVersionId: 'v1' }];
    data.versions = [version({ status: 'submitted', createdBy: 'me' })];
    show('contact');
    expect(screen.getByRole('button', { name: 'Approve and publish' })).toBeDisabled();
  });

  it('lets the named CEO approve a page they worked on', () => {
    settings.approver = 'me';
    data.items = [{ ...head, pendingVersionId: 'v1' }];
    data.versions = [version({ status: 'submitted', createdBy: 'me' })];
    show('contact');
    settings.approver = null;
    expect(screen.getByRole('button', { name: 'Approve and publish' })).toBeEnabled();
  });

  it('says so for a page that does not exist', () => {
    show('nope');
    expect(screen.getByText('There is no such page')).toBeInTheDocument();
  });
});
