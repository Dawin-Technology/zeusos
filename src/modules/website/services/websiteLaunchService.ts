/**
 * Whether the website may be published to its public address. Off until an admin
 * turns it on. Read by functions/src/website/websitePublish.js before it starts a
 * build, and by the website's own live build (scripts/launch.mjs there).
 */
import { doc, onSnapshot, serverTimestamp, type Unsubscribe } from 'firebase/firestore';
import { auth, db } from '@/shared/services/firebase';
import { setDoc } from '@/shared/services/firebase/firestore-writes';

const launchRef = () => doc(db, 'systemSettings', 'websiteLaunch');

export function subscribeToWebsitePublishing(onData: (on: boolean) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(launchRef(), (snap) => onData(snap.data()?.publicSite === true), onError);
}

export async function setWebsitePublishing(on: boolean): Promise<void> {
  await setDoc(launchRef(), { publicSite: on, changedBy: auth.currentUser?.uid ?? null, changedAt: serverTimestamp() }, { merge: true });
}
