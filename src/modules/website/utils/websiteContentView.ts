/**
 * What the Website screens show. The server decides; this only predicts, so a
 * button isn't offered that the server would refuse (websiteContentPlan.js).
 */
import { CONTENT_FIELDS, type WebsiteContentType } from '../constants/contentFields';
import type { WebsiteContentVersion } from '../types';

/** Everyone who shaped a version. None of them may approve it. */
export function workedOnVersion(version: WebsiteContentVersion, uid: string): boolean {
  return [version.createdBy, version.updatedBy, version.submittedBy, ...(version.editorUids ?? [])].includes(uid);
}

export function missingRequiredFields(type: WebsiteContentType, title: string, data: Record<string, unknown>): string[] {
  const missing = title.trim() ? [] : ['Title'];
  for (const field of CONTENT_FIELDS[type]) {
    const value = data[field.key];
    if (field.required && !(typeof value === 'string' && value.trim())) missing.push(field.label);
  }
  return missing;
}

/** The newest version of a given status. Ids don't sort; timestamps can be pending. */
export function latestWithStatus(versions: WebsiteContentVersion[], status: string): WebsiteContentVersion | null {
  return versions.find((v) => v.status === status) ?? null;
}
