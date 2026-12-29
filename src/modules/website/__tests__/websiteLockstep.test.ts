/**
 * The website editor's required fields match what the server demands, the screens'
 * prediction of who can approve matches the server's rule, and both sides read the
 * same section registry.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT_FIELDS, CONTENT_TYPES, COMPANY_LABELS } from '../constants/contentFields';
import { SECTION_TYPES, SITE_PAGES } from '../constants/websiteSections';
import { missingRequiredFields, workedOnVersion } from '../utils/websiteContentView';
import type { WebsiteContentVersion } from '../types';

const plan = createRequire(import.meta.url)('../../../../functions/src/website/lib/websiteContentPlan.js');

describe('website content lockstep', () => {
  it('offers the same types and brands as the server', () => {
    expect([...CONTENT_TYPES].sort()).toEqual([...plan.CONTENT_TYPES].sort());
    expect(Object.keys(COMPANY_LABELS).sort()).toEqual([...plan.COMPANY_IDS].sort());
  });

  it.each(CONTENT_TYPES)('%s marks the fields the server requires', (type) => {
    const required = CONTENT_FIELDS[type].filter((f) => f.required).map((f) => f.key);
    expect(required.sort()).toEqual([...plan.REQUIRED_FIELDS[type]].sort());
  });

  it('offers the project story as optional long text', () => {
    // The website build (zeusgroup-website, scripts/content.mjs) reads these exact keys.
    for (const key of ['challenge', 'idea', 'work']) {
      const field = CONTENT_FIELDS.project.find((f) => f.key === key);
      expect(field?.kind).toBe('textarea');
      expect(field?.required).toBeFalsy();
    }
    expect(missingRequiredFields('project', 'Wave', { meta: 'Launch' })).toEqual([]);
  });

  it('predicts missing fields the way the server refuses them', () => {
    expect(missingRequiredFields('figure', '', {})).toHaveLength(5);
    expect(plan.contentProblems('figure', '', {})).toHaveLength(5);
  });

  it('predicts who cannot approve from the same people as the server', () => {
    const version = { createdBy: 'a', updatedBy: 'b', submittedBy: 'c', editorUids: ['a', 'b', 'd'] } as WebsiteContentVersion;
    const server = plan.contributorsOf(version);
    for (const uid of ['a', 'b', 'c', 'd', 'e']) expect(workedOnVersion(version, uid)).toBe(server.has(uid));
  });
});

describe('website sections', () => {
  it('the app and the server read the same registry', () => {
    const read = (p: string) => readFileSync(p, 'utf8');
    expect(read('src/modules/website/constants/websiteSections.json')).toBe(read('functions/src/website/lib/websiteSections.json'));
  });

  it('every brand has a page, and every section sits on a real page', () => {
    for (const id of Object.keys(COMPANY_LABELS).filter((k) => k !== 'zeus-group')) expect(SITE_PAGES[id]).toBeTruthy();
    for (const type of Object.values(SECTION_TYPES)) for (const page of type.pages) expect(SITE_PAGES[page]).toBeTruthy();
  });
});
