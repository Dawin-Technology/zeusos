/**
 * Backfill `subsidiaryOrgId` on time entries posted before the brand-scoped
 * team-time view shipped (Phase 5.D depth; DawinOS TECH-DEL-2026-0053).
 *
 * `postTimeEntry` now copies the parent IWO's `subsidiaryOrgId` onto each
 * `internal_work_orders/{iwoId}/time_entries/{id}` doc; the `/time/team`
 * brand view and its rules clause match that field. Older entries have no
 * brand, so a brand lead never sees them. This copies the brand forward.
 *
 * Buckets (functions/src/assignment/lib/timeEntryBrandBackfill.js):
 *   ok / backfill / drift / orphan. Only `backfill` is written. `drift`
 *   (entry names a different brand than its IWO) is listed for review and
 *   never touched.
 *
 * Usage (Application Default Credentials with access to project zeusos):
 *   node scripts/backfill-time-entry-subsidiary.cjs            # dry run
 *   node scripts/backfill-time-entry-subsidiary.cjs --apply    # write
 *
 * Idempotent: after an apply, a re-run shows the written rows under `ok`.
 */
const path = require('path');
const admin = require(require.resolve('firebase-admin', { paths: [path.join(__dirname, '..', 'functions')] }));
const { planTimeEntryBrand, iwoIdOf } = require('../functions/src/assignment/lib/timeEntryBrandBackfill');

const APPLY = process.argv.includes('--apply');
const PROJECT_ID = 'zeusos';
const BATCH_LIMIT = 400;
const SAMPLE = 5;

async function main() {
  admin.initializeApp({ projectId: PROJECT_ID });
  const db = admin.firestore();

  const snap = await db.collectionGroup('time_entries').get();
  const iwoCache = new Map();
  const loadIwo = async (iwoId) => {
    if (!iwoId) return null;
    if (!iwoCache.has(iwoId)) {
      const doc = await db.doc(`internal_work_orders/${iwoId}`).get();
      iwoCache.set(iwoId, doc.exists ? doc.data() : null);
    }
    return iwoCache.get(iwoId);
  };

  const buckets = { ok: [], backfill: [], drift: [], orphan: [] };
  for (const doc of snap.docs) {
    const entry = doc.data();
    const iwo = await loadIwo(iwoIdOf(doc.ref.path, entry));
    const plan = planTimeEntryBrand(entry, iwo);
    buckets[plan.bucket].push({ ref: doc.ref, subsidiaryOrgId: plan.subsidiaryOrgId, entryBrand: entry.subsidiaryOrgId, iwoBrand: iwo && iwo.subsidiaryOrgId });
  }

  console.log(`project ${PROJECT_ID} · ${snap.size} time entries · ${iwoCache.size} IWOs`);
  for (const [name, rows] of Object.entries(buckets)) {
    console.log(`  ${name.padEnd(8)} ${rows.length}`);
    for (const r of rows.slice(0, SAMPLE)) {
      const extra = name === 'drift' ? ` (entry ${r.entryBrand}, IWO ${r.iwoBrand})` : name === 'backfill' ? ` → ${r.subsidiaryOrgId}` : '';
      console.log(`      ${r.ref.path}${extra}`);
    }
  }
  if (buckets.drift.length) {
    console.log('\nDrift rows are never written. Review them by hand:');
    for (const r of buckets.drift) console.log(`  ${r.ref.path} (entry ${r.entryBrand}, IWO ${r.iwoBrand})`);
  }

  if (!APPLY) {
    console.log('\nDry run. Pass --apply to write the backfill bucket.');
    return;
  }

  let written = 0;
  for (let i = 0; i < buckets.backfill.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const r of buckets.backfill.slice(i, i + BATCH_LIMIT)) {
      batch.update(r.ref, { subsidiaryOrgId: r.subsidiaryOrgId });
    }
    await batch.commit();
    written += Math.min(BATCH_LIMIT, buckets.backfill.length - i);
  }
  console.log(`\nWrote subsidiaryOrgId on ${written} time entries.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
