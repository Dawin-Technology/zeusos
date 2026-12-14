/**
 * Dates on a record page. A Firestore date arrives as a Timestamp, a plain
 * `{ seconds }` map, an ISO string, epoch millis or a Date; a missing one is
 * null, never "today" (a missing joining date must not read as a tenure of
 * zero months).
 */
export type RecordDateLike =
  | Date
  | string
  | number
  | { toDate?: () => Date; seconds?: number; _seconds?: number }
  | null
  | undefined;

export function toRecordDate(value: RecordDateLike): Date | null {
  if (value === null || value === undefined || value === '') return null;
  let date: Date | null = null;
  if (value instanceof Date) date = value;
  else if (typeof value === 'string' || typeof value === 'number') date = new Date(value);
  else if (typeof value.toDate === 'function') date = value.toDate();
  else if (typeof value.seconds === 'number') date = new Date(value.seconds * 1000);
  else if (typeof value._seconds === 'number') date = new Date(value._seconds * 1000);
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** "14 Dec 2026", or the fallback when there is no usable date. */
export function formatRecordDate(value: RecordDateLike, fallback = '—'): string {
  const date = toRecordDate(value);
  if (!date) return fallback;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "14 Dec 2026, 09:30". */
export function formatRecordDateTime(value: RecordDateLike, fallback = '—'): string {
  const date = toRecordDate(value);
  if (!date) return fallback;
  return `${formatRecordDate(date)}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Whole days from `value` to `now` (negative when `value` is ahead). Null without a date. */
export function daysSince(value: RecordDateLike, now: Date = new Date()): number | null {
  const date = toRecordDate(value);
  if (!date) return null;
  const start = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((end - start) / 86_400_000);
}

/** "today", "3 days ago", "in 2 days"; the fallback without a date. */
export function formatRelativeDays(value: RecordDateLike, now: Date = new Date(), fallback = '—'): string {
  const days = daysSince(value, now);
  if (days === null) return fallback;
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days === -1) return 'tomorrow';
  return days > 0 ? `${days} days ago` : `in ${-days} days`;
}

/** "2 years, 3 months" between two dates; null when the start is missing or ahead of the end. */
export function formatTenure(start: RecordDateLike, end: RecordDateLike | Date = new Date()): string | null {
  const from = toRecordDate(start);
  const to = toRecordDate(end) ?? new Date();
  if (!from || from.getTime() > to.getTime()) return null;
  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (to.getDate() < from.getDate()) months -= 1;
  if (months < 1) return 'Under a month';
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const y = years > 0 ? `${years} year${years === 1 ? '' : 's'}` : '';
  const m = rest > 0 ? `${rest} month${rest === 1 ? '' : 's'}` : '';
  return [y, m].filter(Boolean).join(', ');
}

/** Two capital letters for an avatar tile. */
export function recordInitials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}
