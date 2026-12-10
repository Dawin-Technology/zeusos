/**
 * The section registry, for the page editor. websiteSections.json is a byte-for-byte
 * copy of the one the server validates against (website-content-lockstep.test.ts).
 */
import registry from './websiteSections.json';
import type { FieldDef } from './contentFields';

export interface SectionType {
  label: string;
  pages: string[];
  locked?: boolean;
  repeatable?: boolean;
  source?: string;
  settings: FieldDef[];
  blocks?: { label: string; min?: number; help?: string; fields: FieldDef[] };
}

export interface PageSection {
  id: string;
  type: string;
  settings: Record<string, unknown>;
  blocks?: Record<string, unknown>[];
  hidden?: boolean;
}

export const SECTION_TYPES = registry.types as unknown as Record<string, SectionType>;
export const SITE_PAGES = registry.pages as Record<string, { label: string; path: string | null }>;
export const templateIdFor = (pageKey: string) => `page--${pageKey}`;
