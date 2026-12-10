/**
 * The website profile HR saves: consent fails closed, and consent once
 * recorded keeps its date and recorder through later edits.
 */
import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { buildWebsiteProfile } from '../../services/employeeWebsiteProfile.service';

const actor = { id: 'hr1', name: 'Hana' };
const now = Timestamp.fromMillis(1_800_000_000_000);

describe('buildWebsiteProfile', () => {
  it('refuses to show a person who has not agreed', () => {
    expect(() => buildWebsiteProfile({ showOnWebsite: true, consentGiven: false, tier: 'team' }, undefined, actor, now)).toThrow(/consent/);
  });

  it('stamps consent once, and keeps the first record through later edits', () => {
    const first = buildWebsiteProfile({ showOnWebsite: true, consentGiven: true, tier: 'leadership', bio: ' Hello ' }, undefined, actor, now);
    expect(first).toMatchObject({ showOnWebsite: true, consentGiven: true, tier: 'leadership', bio: 'Hello', updatedBy: 'hr1', consentRecordedBy: 'hr1', consentRecordedByName: 'Hana', consentRecordedAt: now });

    const later = Timestamp.fromMillis(1_900_000_000_000);
    const second = buildWebsiteProfile(
      { showOnWebsite: true, consentGiven: true, tier: 'team' },
      { showOnWebsite: true, consentGiven: true, tier: 'leadership', consentRecordedAt: now, consentRecordedBy: 'hr1', consentRecordedByName: 'Hana' },
      { id: 'hr2', name: 'Imani' },
      later,
    );
    expect(second).toMatchObject({ updatedBy: 'hr2', consentRecordedBy: 'hr1', consentRecordedAt: now });
    expect(second).not.toHaveProperty('bio');
  });

  it('withdrawn consent carries no consent record, and a re-grant is a new one', () => {
    const off = buildWebsiteProfile({ showOnWebsite: false, consentGiven: false, tier: 'team' }, { showOnWebsite: true, consentGiven: true, tier: 'team', consentRecordedBy: 'hr1' }, actor, now);
    expect(off).not.toHaveProperty('consentRecordedBy');
    const again = buildWebsiteProfile({ showOnWebsite: false, consentGiven: true, tier: 'team' }, { showOnWebsite: false, consentGiven: false, tier: 'team', consentRecordedBy: 'old' }, { id: 'hr3', name: 'Jo' }, now);
    expect(again.consentRecordedBy).toBe('hr3');
  });

  it('refuses a portrait that is not https, and an order outside 1 to 30', () => {
    expect(() => buildWebsiteProfile({ showOnWebsite: false, consentGiven: false, tier: 'team', portraitUrl: 'data:image/png;base64,AAAA' }, undefined, actor, now)).toThrow(/https/);
    expect(() => buildWebsiteProfile({ showOnWebsite: false, consentGiven: false, tier: 'team', sortOrder: 31 }, undefined, actor, now)).toThrow(/between 1 and 30/);
  });
});
