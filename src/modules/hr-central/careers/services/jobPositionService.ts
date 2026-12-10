/**
 * Job positions: live reads, and thin wrappers over the callables in
 * functions/src/hr-central/job-positions.js. Rules give parent-org staff
 * read-only access; nobody writes from a client.
 */
import { collection, doc, onSnapshot, orderBy, query, type Timestamp, type Unsubscribe } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '@/shared/services/firebase';

const functions = getFunctions(app, 'europe-west1');

export type JobPositionStatus = 'draft' | 'open' | 'closed' | 'filled';
export type AdvertState = 'none' | 'pending' | 'live' | 'live_change_pending';

export interface JobPositionInput {
  title: string;
  /** A `role_profiles` id. Optional: it says which role the hire will be assigned to. */
  roleProfileId?: string | null;
  companyId: string;
  department?: string;
  place?: string;
  employmentType?: string;
  openings?: number;
  hiringManager?: { id: string; name: string } | null;
  closes?: string | null;
  summary?: string;
  do?: string[];
  qualifications?: string[];
  bring?: string[];
  linkLabel?: string;
  prompt?: string;
}

export interface JobPosition extends JobPositionInput {
  id: string;
  number: string;
  status: JobPositionStatus;
  postOnWebsite?: boolean;
  advertState?: AdvertState;
  /** The advert version waiting for approval, copied here so this page need not read website content. */
  advertPendingVersionId?: string | null;
  applicationCount?: number;
  updatedAt?: Timestamp;
}

export function subscribeToJobPositions(onData: (rows: JobPosition[]) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'job_positions'), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobPosition)),
    onError,
  );
}

export function subscribeToJobPosition(id: string, onData: (row: JobPosition | null) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'job_positions', id),
    (snap) => onData(snap.exists() ? ({ id: snap.id, ...snap.data() } as JobPosition) : null),
    onError,
  );
}

export function subscribeToAdvertApprover(onData: (uid: string | null) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(doc(db, 'systemSettings', 'websiteForms'), (snap) => onData((snap.data()?.advertApproverUid as string | undefined) ?? null), onError);
}

async function call<T>(name: string, input: unknown): Promise<T> {
  return (await httpsCallable(functions, name)(input)).data as T;
}

export const saveJobPosition = (input: JobPositionInput & { positionId?: string }) =>
  call<{ positionId: string; number: string }>('saveJobPosition', input);
export const setJobPositionStatus = (positionId: string, status: JobPositionStatus) => call('setJobPositionStatus', { positionId, status });
export const setJobPositionPosted = (positionId: string, post: boolean) => call('setJobPositionPosted', { positionId, post });
export const decideJobAdvert = (positionId: string, versionId: string, decision: 'approve' | 'reject', reason?: string) =>
  call('decideWebsiteContent', { contentId: `role--${positionId}`, versionId, decision, reason });
export const linkJobApplication = (applicationId: string, positionId: string | null) => call('linkJobApplication', { applicationId, positionId });
