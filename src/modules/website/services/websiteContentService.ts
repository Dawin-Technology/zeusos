/**
 * Website content: live reads, and thin wrappers over the callables in
 * functions/src/website/websiteContent.js (europe-west1). Nothing here writes Firestore; the
 * rules give every client read-only access.
 */
import { collection, doc, onSnapshot, orderBy, query, where, type Unsubscribe } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '@/core/services/firebase/config';
import { db } from '@/shared/services/firebase';
import type { WebsiteContent, WebsiteContentVersion } from '../types';

/** The website callables run in europe-west1, like the other ported modules. */
export const websiteFunctions = getFunctions(app, 'europe-west1');
if (import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === 'true') {
  connectFunctionsEmulator(websiteFunctions, 'localhost', 5001);
}

const COLLECTION = 'website_content';
type OnError = (error: Error) => void;

export function subscribeToWebsiteContent(onData: (rows: WebsiteContent[]) => void, onError?: OnError): Unsubscribe {
  return onSnapshot(
    query(collection(db, COLLECTION), orderBy('updatedAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WebsiteContent)),
    onError,
  );
}

/** `!= null` also matches only documents that carry the field, which every submitted item does. */
export function subscribeToPendingWebsiteContent(onData: (rows: WebsiteContent[]) => void, onError?: OnError): Unsubscribe {
  return onSnapshot(
    query(collection(db, COLLECTION), where('pendingVersionId', '!=', null)),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WebsiteContent)),
    onError,
  );
}

export function subscribeToWebsiteItem(id: string, onData: (row: WebsiteContent | null) => void, onError?: OnError): Unsubscribe {
  return onSnapshot(
    doc(db, COLLECTION, id),
    (snap) => onData(snap.exists() ? ({ id: snap.id, ...snap.data() } as WebsiteContent) : null),
    onError,
  );
}

export function subscribeToWebsiteVersions(id: string, onData: (rows: WebsiteContentVersion[]) => void, onError?: OnError): Unsubscribe {
  return onSnapshot(
    query(collection(db, COLLECTION, id, 'versions'), orderBy('updatedAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WebsiteContentVersion)),
    onError,
  );
}

export interface SaveDraftInput {
  contentId?: string;
  versionId?: string;
  basedOnVersionId?: string | null;
  type?: string;
  companyId?: string;
  title: string;
  data: Record<string, unknown>;
  note?: string;
}

async function call<T>(name: string, input: unknown): Promise<T> {
  const result = await httpsCallable(websiteFunctions, name)(input);
  return result.data as T;
}

export const saveWebsiteDraft = (input: SaveDraftInput) =>
  call<{ contentId: string; versionId: string }>('saveWebsiteDraft', input);
export const discardWebsiteDraft = (contentId: string, versionId: string) =>
  call<{ status: string }>('discardWebsiteDraft', { contentId, versionId });
export const submitWebsiteContent = (contentId: string, versionId: string) =>
  call<{ status: string }>('submitWebsiteContent', { contentId, versionId });
export const decideWebsiteContent = (contentId: string, versionId: string, decision: 'approve' | 'reject', reason?: string) =>
  call<{ status: string }>('decideWebsiteContent', { contentId, versionId, decision, reason });
export const unpublishWebsiteContent = (contentId: string, reason: string) =>
  call<{ status: string }>('unpublishWebsiteContent', { contentId, reason });

export interface WebsitePublishStatus {
  state?: 'idle' | 'running';
  startedAtMs?: number;
  rebuildRequested?: boolean;
  lastSuccessAtMs?: number;
  lastResult?: { status: string; message?: string | null; logUrl?: string | null; finishedAtMs: number };
}

export function subscribeToWebsitePublishStatus(onData: (status: WebsitePublishStatus | null) => void, onError?: OnError): Unsubscribe {
  return onSnapshot(
    doc(db, 'website_publish', 'status'),
    (snap) => onData(snap.exists() ? (snap.data() as WebsitePublishStatus) : null),
    onError,
  );
}

/** `held`: publishing is switched off, so nothing started. */
export async function publishWebsiteNow(): Promise<{ started: boolean; held?: boolean }> {
  const res = await httpsCallable<unknown, { started: boolean; held?: boolean }>(websiteFunctions, 'publishWebsiteNow')({});
  return res.data;
}

export interface WebsitePreviewStatus {
  state?: 'running' | 'idle';
  contentId?: string;
  versionId?: string;
  url?: string | null;
  lastResult?: { status: string; message?: string | null };
}

export function subscribeToWebsitePreview(onData: (status: WebsitePreviewStatus | null) => void, onError?: OnError): Unsubscribe {
  return onSnapshot(
    doc(db, 'website_publish', 'preview'),
    (snap) => onData(snap.exists() ? (snap.data() as WebsitePreviewStatus) : null),
    onError,
  );
}

export async function previewWebsiteDraft(contentId: string, versionId: string): Promise<void> {
  await httpsCallable(websiteFunctions, 'previewWebsiteDraft')({ contentId, versionId });
}
