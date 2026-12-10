/**
 * Firestore rules — Website CMS + careers (docs/WEBSITE_CMS.md).
 *
 * Parent-org staff read website content, its versions, the publish status,
 * positions and applications; a brand member reads none of it; NOBODY writes
 * any of it from a client (callables only); enquiries, the form rate limiter
 * and the careers counters are closed; and a person's website profile on
 * their employee record is changed by parent-org staff only.
 *
 * Requires the Firestore emulator (port 8080). Run:
 *   npm run test:rules:emulated
 */

import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { bootstrap, teardown, seedFixtures, PARENT_ADMIN_UID, SUBSIDIARY_USER_UID } from './setup';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await bootstrap();
  await seedFixtures(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'website_content', 'page--home'), { type: 'template', title: 'Home', status: 'published', pendingVersionId: null });
    await setDoc(doc(db, 'website_content', 'page--home', 'versions', 'v1'), { status: 'published', createdBy: PARENT_ADMIN_UID });
    await setDoc(doc(db, 'website_publish', 'status'), { state: 'idle' });
    await setDoc(doc(db, 'website_enquiries', 'e1'), { name: 'A Client', email: 'a@client.test' });
    await setDoc(doc(db, 'website_form_rate_limits', 'r1'), { count: 1 });
    await setDoc(doc(db, 'job_positions', 'p1'), { title: 'Art Director', status: 'open', companyId: 'labyrinth' });
    await setDoc(doc(db, 'job_applications', 'a1'), { name: 'An Applicant', positionId: 'p1' });
    await setDoc(doc(db, 'careers_counters', 'job_applications'), { next: 2 });
    await setDoc(doc(db, 'employees', 'emp1'), { firstName: 'Ada', lastName: 'Okello', employmentStatus: 'active' });
  });
});

afterAll(async () => {
  await teardown();
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe('website CMS rules — read', () => {
  test('parent-org staff read content, versions, publish status, positions and applications', async () => {
    const db = as(PARENT_ADMIN_UID);
    await assertSucceeds(getDoc(doc(db, 'website_content', 'page--home')));
    await assertSucceeds(getDoc(doc(db, 'website_content', 'page--home', 'versions', 'v1')));
    await assertSucceeds(getDoc(doc(db, 'website_publish', 'status')));
    await assertSucceeds(getDoc(doc(db, 'job_positions', 'p1')));
    await assertSucceeds(getDoc(doc(db, 'job_applications', 'a1')));
  });

  test('a brand member reads none of it', async () => {
    const db = as(SUBSIDIARY_USER_UID);
    await assertFails(getDoc(doc(db, 'website_content', 'page--home')));
    await assertFails(getDoc(doc(db, 'website_content', 'page--home', 'versions', 'v1')));
    await assertFails(getDoc(doc(db, 'website_publish', 'status')));
    await assertFails(getDoc(doc(db, 'job_positions', 'p1')));
    await assertFails(getDoc(doc(db, 'job_applications', 'a1')));
  });

  test('enquiries, the rate limiter and the counters are closed to everyone', async () => {
    const db = as(PARENT_ADMIN_UID);
    await assertFails(getDoc(doc(db, 'website_enquiries', 'e1')));
    await assertFails(getDoc(doc(db, 'website_form_rate_limits', 'r1')));
    await assertFails(getDoc(doc(db, 'careers_counters', 'job_applications')));
  });
});

describe('website CMS rules — no client writes', () => {
  test('not even a parent-org admin publishes, approves or edits from a client', async () => {
    const db = as(PARENT_ADMIN_UID);
    await assertFails(updateDoc(doc(db, 'website_content', 'page--home'), { status: 'unpublished' }));
    await assertFails(setDoc(doc(db, 'website_content', 'figure--new'), { type: 'figure', title: 'x' }));
    await assertFails(updateDoc(doc(db, 'website_content', 'page--home', 'versions', 'v1'), { status: 'published', approvedBy: PARENT_ADMIN_UID }));
    await assertFails(setDoc(doc(db, 'website_publish', 'status'), { state: 'running' }));
    await assertFails(updateDoc(doc(db, 'job_positions', 'p1'), { status: 'filled' }));
    await assertFails(updateDoc(doc(db, 'job_applications', 'a1'), { positionId: null }));
    await assertFails(setDoc(doc(db, 'website_enquiries', 'e2'), { name: 'x' }));
  });
});

describe('website profile on the employee record', () => {
  test('parent-org staff record consent and the profile', async () => {
    await assertSucceeds(updateDoc(doc(as(PARENT_ADMIN_UID), 'employees', 'emp1'), { websiteProfile: { showOnWebsite: true, consentGiven: true, tier: 'team' } }));
  });

  test('a brand member cannot put a person on the website, nor fake where the profile stands', async () => {
    const db = as(SUBSIDIARY_USER_UID);
    await assertFails(updateDoc(doc(db, 'employees', 'emp1'), { websiteProfile: { showOnWebsite: true, consentGiven: true, tier: 'leadership' } }));
    await assertFails(updateDoc(doc(db, 'employees', 'emp1'), { websiteState: 'live' }));
  });

  test('a brand member still edits the rest of an employee record', async () => {
    await assertSucceeds(updateDoc(doc(as(SUBSIDIARY_USER_UID), 'employees', 'emp1'), { preferredName: 'Addie' }));
  });
});
