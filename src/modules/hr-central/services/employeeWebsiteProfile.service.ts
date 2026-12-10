/**
 * Saving a person's website profile (`employees/{id}.websiteProfile`). The
 * `websitePersonSync` trigger turns it into `person` content that waits for a
 * second person's approval; turning it off, or withdrawing consent, takes the
 * person off the site at once. Rules let only parent-org staff change it.
 */
import { doc, Timestamp, updateDoc } from 'firebase/firestore';
import { db } from '@/shared/services/firebase';
import type { EmployeeWebsiteProfile } from '../types/employee.types';

export interface ProfileActor {
  id: string;
  name: string;
}

const HTTPS = /^https:\/\//i;
const HTTP = /^https?:\/\//i;

/** The stored profile, or the reason it cannot be saved. Pure, so it is tested without Firestore. */
export function buildWebsiteProfile(
  profile: EmployeeWebsiteProfile,
  previous: EmployeeWebsiteProfile | undefined,
  actor: ProfileActor,
  now: Timestamp,
): Record<string, unknown> {
  if (profile.sortOrder != null && (!Number.isInteger(profile.sortOrder) || profile.sortOrder < 1 || profile.sortOrder > 30)) {
    throw new Error('Website order must be a whole number between 1 and 30.');
  }
  if (profile.showOnWebsite && !profile.consentGiven) {
    throw new Error('Record the person\u2019s consent before showing them on the website.');
  }
  const portrait = profile.portraitUrl?.trim();
  if (portrait && !HTTPS.test(portrait)) throw new Error('The portrait must be an https:// image address.');
  const link = profile.profileUrl?.trim();
  if (link && !HTTP.test(link)) throw new Error('The profile link must start with https://.');

  const next: Record<string, unknown> = {
    showOnWebsite: Boolean(profile.showOnWebsite),
    consentGiven: Boolean(profile.consentGiven),
    tier: profile.tier === 'leadership' ? 'leadership' : 'team',
    updatedBy: actor.id,
  };
  if (profile.consentGiven) {
    const kept = previous?.consentGiven ? previous : undefined;
    next.consentRecordedAt = kept?.consentRecordedAt ?? now;
    next.consentRecordedBy = kept?.consentRecordedBy ?? actor.id;
    next.consentRecordedByName = kept?.consentRecordedByName ?? actor.name;
  }
  // Firestore rejects `undefined`, so optional text is written only when set.
  for (const key of ['displayName', 'role', 'bio', 'profileUrl', 'portraitUrl'] as const) {
    const v = profile[key]?.trim();
    if (v) next[key] = v;
  }
  if (profile.sortOrder != null) next.sortOrder = profile.sortOrder;
  return next;
}

export async function setEmployeeWebsiteProfile(
  employeeId: string,
  profile: EmployeeWebsiteProfile,
  previous: EmployeeWebsiteProfile | undefined,
  actor: ProfileActor,
): Promise<void> {
  const now = Timestamp.now();
  await updateDoc(doc(db, 'employees', employeeId), {
    websiteProfile: buildWebsiteProfile(profile, previous, actor, now),
    updatedBy: actor.id,
    updatedAt: now,
  });
}
