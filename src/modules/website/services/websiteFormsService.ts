/**
 * Settings for the website's public forms, read by functions/src/website/. Admin
 * only in the rules, like the rest of systemSettings.
 */
import { doc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
import { db } from '@/shared/services/firebase';
import { setDoc } from '@/shared/services/firebase/firestore-writes';

export interface WebsiteFormSettings {
  /** Owns the lead each website enquiry becomes. Without one, every parent-org principal is told. */
  triageOwner?: { uid: string; name: string } | null;
  /** How long an application and its CV are kept. The careers form states it. */
  applicationRetentionMonths?: number;
  /** Months after the last contact that a website enquiry and its lead are deleted. Unset: never. */
  enquiryRetentionMonths?: number | null;
  /** The one person who may approve a job's advert, a staff profile or a page layout they worked on. */
  advertApproverUid?: string | null;
  advertApproverName?: string | null;
}

const settingsRef = () => doc(db, 'systemSettings', 'websiteForms');

export function subscribeToWebsiteFormSettings(onData: (settings: WebsiteFormSettings) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(settingsRef(), (snap) => onData((snap.data() as WebsiteFormSettings | undefined) ?? {}), onError);
}

export async function saveWebsiteFormSettings(patch: WebsiteFormSettings): Promise<void> {
  await setDoc(settingsRef(), patch, { merge: true });
}
