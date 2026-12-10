/**
 * Changes to a page's section list. The server decides what can be submitted
 * (templateProblems in functions/src/website/lib/websiteContentPlan.js); this keeps the
 * editor from offering what it would refuse.
 */
import { SECTION_TYPES, type PageSection } from '../constants/websiteSections';

/** A section type that can be added to this page now. */
export function addableTypes(pageKey: string, sections: PageSection[]): string[] {
  return Object.entries(SECTION_TYPES)
    .filter(([key, type]) => type.pages.includes(pageKey) && (type.repeatable || !sections.some((s) => s.type === key)))
    .map(([key]) => key);
}

export function newSection(type: string, sections: PageSection[]): PageSection {
  const taken = new Set(sections.map((s) => s.id));
  let n = 1;
  while (taken.has(n === 1 ? type : `${type}-${n}`)) n += 1;
  return { id: n === 1 ? type : `${type}-${n}`, type, settings: {}, blocks: [] };
}

/** A page with no layout yet starts with the sections it cannot go without. */
export function startingSections(pageKey: string): PageSection[] {
  return Object.entries(SECTION_TYPES)
    .filter(([, type]) => type.locked && type.pages.includes(pageKey))
    .map(([key]) => ({ id: key, type: key, settings: {}, blocks: [] }));
}

export function moveSection(sections: PageSection[], fromId: string, toId: string): PageSection[] {
  const from = sections.findIndex((s) => s.id === fromId);
  const to = sections.findIndex((s) => s.id === toId);
  if (from < 0 || to < 0 || from === to) return sections;
  const next = [...sections];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

const filled = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === 'string' && v.trim() !== '');

/** What still needs filling, in the server's terms. */
export function missingInSections(sections: PageSection[]): string[] {
  const missing: string[] = [];
  for (const section of sections) {
    const type = SECTION_TYPES[section.type];
    if (!type) continue;
    for (const f of type.settings) if (f.required && !filled(section.settings?.[f.key])) missing.push(`${type.label}: ${f.label}`);
    const blocks = section.blocks ?? [];
    if (type.blocks?.min && blocks.length < type.blocks.min) missing.push(`${type.label}: at least ${type.blocks.min} ${type.blocks.label.toLowerCase()}`);
    blocks.forEach((b, i) => {
      for (const f of type.blocks?.fields ?? []) if (f.required && !filled(b[f.key])) missing.push(`${type.label}, ${type.blocks?.label.toLowerCase()} ${i + 1}: ${f.label}`);
    });
  }
  return missing;
}
