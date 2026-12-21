/**
 * Pure planner for the `time_entries.subsidiaryOrgId` backfill
 * (Phase 5.D depth; DawinOS TECH-DEL-2026-0053).
 *
 * `postTimeEntry` stamps the parent IWO's `subsidiaryOrgId` on every entry
 * so the brand-scoped `/time/team` view can query the collection group by
 * that field. Entries posted before that change carry no brand and stay
 * invisible to a brand lead. This decides, per entry, what the backfill
 * does. No Firebase imports.
 *
 * Buckets:
 *   ok        the entry already names the IWO's brand        (no write)
 *   backfill  no brand on the entry, the IWO names one       (write it)
 *   drift     the entry names a different brand than its IWO (never written:
 *             someone moved the IWO or wrote the entry by hand; review it)
 *   orphan    the parent IWO is missing or names no brand    (no write)
 */

function brandOf(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * @param {Record<string, unknown>} entry the time_entries doc data
 * @param {Record<string, unknown> | null} iwo the parent IWO doc data, or null
 * @returns {{ bucket: 'ok'|'backfill'|'drift'|'orphan', subsidiaryOrgId: string|null }}
 */
function planTimeEntryBrand(entry, iwo) {
  const iwoBrand = iwo ? brandOf(iwo.subsidiaryOrgId) : null;
  const entryBrand = brandOf(entry && entry.subsidiaryOrgId);
  if (!iwoBrand) return { bucket: 'orphan', subsidiaryOrgId: null };
  if (!entryBrand) return { bucket: 'backfill', subsidiaryOrgId: iwoBrand };
  if (entryBrand === iwoBrand) return { bucket: 'ok', subsidiaryOrgId: iwoBrand };
  return { bucket: 'drift', subsidiaryOrgId: null };
}

/**
 * The IWO id an entry belongs to: the path parent first, then the field.
 * @param {string} path e.g. internal_work_orders/iwo_1/time_entries/te_1
 * @param {Record<string, unknown>} entry
 */
function iwoIdOf(path, entry) {
  const parts = String(path || '').split('/');
  if (parts.length >= 4 && parts[0] === 'internal_work_orders' && parts[2] === 'time_entries') return parts[1];
  return brandOf(entry && entry.iwoId);
}

module.exports = { planTimeEntryBrand, iwoIdOf };
