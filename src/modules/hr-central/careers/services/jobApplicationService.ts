/**
 * Applications from the public website. Read-only here: only the server writes
 * them, and a CV is reached through a short-lived link from the server.
 */
import { collection, onSnapshot, orderBy, query, type Timestamp, type Unsubscribe } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '@/shared/services/firebase';

const functions = getFunctions(app, 'europe-west1');

export interface JobApplication {
  id: string;
  reference: string;
  roleSlug: string;
  roleTitle: string;
  name: string;
  email: string;
  phone?: string;
  location?: string;
  years?: string;
  link?: string;
  note?: string;
  heardFrom?: string;
  deleteAfterMs: number;
  positionId?: string | null;
  positionNumber?: string | null;
  receivedAfterClose?: boolean;
  createdAt?: Timestamp;
}

export function subscribeToJobApplications(onData: (rows: JobApplication[]) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'job_applications'), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication)),
    onError,
  );
}

export async function getJobApplicationCvUrl(applicationId: string): Promise<string> {
  const res = await httpsCallable<{ applicationId: string }, { url: string }>(functions, 'getJobApplicationCvUrl')({ applicationId });
  return res.data.url;
}
