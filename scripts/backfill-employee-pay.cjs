/**
 * Move pay off the readable employee record (DawinOS TECH-DEL-2026-0045).
 *
 * Pay used to live in `employees/{id}.customFields` (basicSalary, the four
 * allowances, grossSalary, currency), which every signed-in user can read.
 * It now lives in `employee_pay/{id}`, readable only by whoever runs
 * payroll. This copies each person's pay across and deletes the pay keys
 * from `customFields`, both in one batch per person, so pay is never lost
 * and never left behind.
 *
 * Plan per employee (functions/src/hr-central/lib/employeePay.js):
 *   ok     already moved
 *   copy   write the pay record from customFields, then strip them
 *   strip  a pay record exists (never overwritten): only strip customFields
 *   skip   no pay anywhere
 *
 * Nothing about anyone's pay is printed: only ids and counts.
 *
 * Usage (Application Default Credentials with access to project zeusos):
 *   node scripts/backfill-employee-pay.cjs            # dry run
 *   node scripts/backfill-employee-pay.cjs --apply    # write
 *
 * Idempotent: after an apply, a re-run shows everyone under `ok` or `skip`.
 * Deploy the rules and functions of the same commit first: the app reads
 * the pay record and falls back to customFields until this has run.
 */
const path = require('path');
const admin = require(require.resolve('firebase-admin', { paths: [path.join(__dirname, '..', 'functions')] }));
const { EMPLOYEE_PAY_COLLECTION, planEmployeePayMove } = require('../functions/src/hr-central/lib/employeePay');

const APPLY = process.argv.includes('--apply');
const PROJECT_ID = 'zeusos';
const PEOPLE_PER_BATCH = 200; // two writes each, under the 500-write limit
const SAMPLE = 5;

async function main() {
  admin.initializeApp({ projectId: PROJECT_ID });
  const db = admin.firestore();
  const { FieldValue } = admin.firestore;

  const [employees, payRecords] = await Promise.all([
    db.collection('employees').get(),
    db.collection(EMPLOYEE_PAY_COLLECTION).get(),
  ]);
  const payById = new Map(payRecords.docs.map((d) => [d.id, d.data()]));

  const buckets = { ok: [], copy: [], strip: [], skip: [] };
  for (const doc of employees.docs) {
    const plan = planEmployeePayMove(doc.data(), payById.get(doc.id) || null);
    buckets[plan.action].push({ id: doc.id, plan });
  }

  console.log(`project ${PROJECT_ID} · ${employees.size} employees · ${payRecords.size} pay records`);
  for (const [name, rows] of Object.entries(buckets)) {
    console.log(`  ${name.padEnd(6)} ${rows.length}`);
    for (const r of rows.slice(0, SAMPLE)) console.log(`      employees/${r.id}`);
  }

  if (!APPLY) {
    console.log('\nDry run. Pass --apply to copy and strip.');
    return;
  }

  const work = [...buckets.copy, ...buckets.strip];
  const at = new Date();
  let moved = 0;
  for (let i = 0; i < work.length; i += PEOPLE_PER_BATCH) {
    const batch = db.batch();
    for (const { id, plan } of work.slice(i, i + PEOPLE_PER_BATCH)) {
      if (plan.action === 'copy') {
        batch.create(db.collection(EMPLOYEE_PAY_COLLECTION).doc(id), {
          ...plan.pay, employeeId: id, updatedAt: at, updatedBy: 'backfill-employee-pay',
        });
      }
      batch.update(db.collection('employees').doc(id), Object.fromEntries(plan.strip.map((p) => [p, FieldValue.delete()])));
    }
    await batch.commit();
    moved += Math.min(PEOPLE_PER_BATCH, work.length - i);
  }
  console.log(`\nMoved pay for ${moved} employees (${buckets.copy.length} copied, ${buckets.strip.length} stripped only).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
