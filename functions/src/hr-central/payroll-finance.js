/**
 * Payroll to finance: the callables (docs/HR_PORT.md, PR 3).
 *
 *  payeePaymentMethodAction   add / verify / retire / setDefault on
 *                             `payeePaymentMethods/{id}`. The only writer:
 *                             the rules give clients no write, so who added
 *                             and who verified a method is the server's word.
 *  payrollFinanceAction       queueDisbursements (an approved batch becomes
 *                             one payable per payslip in the company's
 *                             expenditure queue), generateConsultantFees
 *                             (one payable per consultant per month, with
 *                             withholding) and recordRemittance (PAYE, NSSF
 *                             or LST paid over).
 *
 * HR is a parent-org shared service, so both open with the staff gate and
 * the parent-org check. Every action appends to the outbox; no event carries
 * an amount or a bank or wallet number.
 */

'use strict';

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { ALLOWED_ORIGINS } = require('../config/cors');
const { assertStaffCaller } = require('../auth/staffGate');
const { assertParentOrgPrincipal } = require('../assignment/lib/auth');
const { appendDomainEvent } = require('../platform/outbox');
const methods = require('./lib/payeeMethodPolicy');
const plan = require('./lib/payrollFinancePlan');

if (!admin.apps.length) admin.initializeApp();

const OPTIONS = { region: 'europe-west1', cors: ALLOWED_ORIGINS, memory: '256MiB' };
const METHODS = 'payeePaymentMethods';
const EMPLOYEES = 'employees';
const { EMPLOYEE_PAY_COLLECTION } = require('./lib/employeePay');
const BATCHES = 'payrollBatches';
const PAYSLIPS = 'payroll';
const REMITTANCES = 'payrollRemittances';
const queueCol = (companyId) => `companies/${companyId}/expenditure_queue`;
const REFUSALS = { not_found: 'not-found', invalid: 'invalid-argument', wrong_state: 'failed-precondition' };
const CHUNK = 150;

async function payrollActor(auth, action) {
  await assertStaffCaller(auth, action);
  await assertParentOrgPrincipal(auth);
  const token = (auth && auth.token) || {};
  return { uid: auth.uid, name: token.name || token.email || null };
}

function asHttps(err) {
  if (err instanceof methods.MethodRefusal || err instanceof plan.FinanceRefusal) {
    return new HttpsError(REFUSALS[err.code] || 'failed-precondition', err.message, { reason: err.code });
  }
  return err;
}

const docId = (value, label) => {
  const id = String(value || '');
  if (!id || id.includes('/')) throw new HttpsError('invalid-argument', `${label} is required.`);
  return id;
};

const nameOf = (e) => e.fullName || `${e.firstName || ''} ${e.lastName || ''}`.trim() || null;

// ── payee payment methods ──────────────────────────────────────

const METHOD_ACTIONS = {
  add: 'add a payment method',
  verify: 'verify a payment method',
  retire: 'retire a payment method',
  setDefault: 'set the default payment method',
};

async function runPayeePaymentMethodAction({
  db, auth, data, now = () => new Date(), assertAuth = payrollActor, appendEvent = appendDomainEvent,
}) {
  const input = data || {};
  const action = String(input.action || '');
  if (!Object.prototype.hasOwnProperty.call(METHOD_ACTIONS, action)) throw new HttpsError('invalid-argument', 'Unknown payment method action.');
  const actor = await assertAuth(auth, METHOD_ACTIONS[action]);
  const ctx = { uid: actor.uid, name: actor.name, now: now() };

  try {
    if (action === 'add') {
      const method = methods.normalizeMethodInput(input);
      const ref = db.collection(METHODS).doc(methods.methodDocId(method));
      const employeeRef = db.collection(EMPLOYEES).doc(method.employeeId);
      return await db.runTransaction(async (tx) => {
        const [snap, employeeSnap] = [await tx.get(ref), await tx.get(employeeRef)];
        if (!employeeSnap.exists || employeeSnap.data().isDeleted === true) throw new methods.MethodRefusal('not_found', 'That staff member was not found.');
        const result = methods.planAdd(snap.exists ? snap.data() : null, method, { ...ctx, payeeName: nameOf(employeeSnap.data()) });
        if (result.outcome === 'created') tx.set(ref, { id: ref.id, payeeType: 'employee', ...result.doc });
        else tx.update(ref, result.doc);
        appendEvent({
          tx, db, eventType: 'PayeePaymentMethodChanged', aggregateType: 'Employee', aggregateId: method.employeeId,
          emittedByUserId: actor.uid, payload: { employeeId: method.employeeId, methodId: ref.id, change: result.outcome, channel: method.channel },
        });
        return { methodId: ref.id, status: 'pending', outcome: result.outcome };
      });
    }

    const ref = db.collection(METHODS).doc(docId(input.methodId, 'methodId'));
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const method = snap.exists ? snap.data() : null;
      let updates;
      let makeDefault = false;
      if (action === 'verify') ({ updates, makeDefault } = methods.planVerify(method, input, ctx));
      else if (action === 'retire') ({ updates } = methods.planRetire(method, input, ctx));
      else { methods.planSetDefault(method); updates = { updatedAt: ctx.now }; makeDefault = true; }

      // One default per person. All reads before any write.
      let others = [];
      if (makeDefault) {
        const q = await tx.get(db.collection(METHODS).where('employeeId', '==', method.employeeId).where('isDefault', '==', true));
        others = q.docs.filter((d) => d.id !== ref.id);
      }
      tx.update(ref, { ...updates, ...(makeDefault ? { isDefault: true } : {}) });
      for (const other of others) tx.update(other.ref, { isDefault: false, updatedAt: ctx.now });
      const change = action === 'verify' ? 'verified' : action === 'retire' ? 'retired' : 'default';
      appendEvent({
        tx, db, eventType: 'PayeePaymentMethodChanged', aggregateType: 'Employee', aggregateId: method.employeeId,
        emittedByUserId: actor.uid, payload: { employeeId: method.employeeId, methodId: ref.id, change, channel: method.channel },
      });
      return { methodId: ref.id, status: updates.status || method.status, isDefault: makeDefault ? true : updates.isDefault === false ? false : !!method.isDefault };
    });
  } catch (err) {
    throw asHttps(err);
  }
}

// ── payroll to finance ─────────────────────────────────────────

const FINANCE_ACTIONS = {
  queueDisbursements: 'send payroll to finance',
  generateConsultantFees: 'raise consultant fees',
  recordRemittance: 'record a statutory remittance',
};

/** Each person's default verified method, keyed by employee id. */
async function defaultMethods(db) {
  const snap = await db.collection(METHODS).where('isDefault', '==', true).get();
  const map = new Map();
  for (const d of snap.docs) {
    const m = d.data();
    if (m.status === 'verified' && m.employeeId) map.set(m.employeeId, { ...m, id: d.id });
  }
  return map;
}

async function queueDisbursements({ db, input, actor, at, fieldValue, appendEvent }) {
  const batchRef = db.collection(BATCHES).doc(docId(input.batchId, 'batchId'));
  const batchSnap = await batchRef.get();
  const batch = batchSnap.exists ? { ...batchSnap.data(), id: batchRef.id } : null;
  plan.assertBatchQueueable(batch);
  const ids = Array.isArray(batch.payrollIds) ? batch.payrollIds.map(String) : [];
  const defaults = await defaultMethods(db);
  const ctx = { uid: actor.uid, now: at };
  const counts = { queued: 0, already_queued: 0, zero_net: 0, not_host: 0, missing: 0, unverified: 0 };
  const queuedIds = [];

  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    // The payslip is re-read inside the transaction, so a second run (or a
    // second person) never raises a second payable for it.
    const done = await db.runTransaction(async (tx) => {
      const read = [];
      for (const id of slice) {
        const ref = db.collection(PAYSLIPS).doc(id);
        read.push({ id, ref, snap: await tx.get(ref) });
      }
      const out = [];
      for (const { id, ref, snap } of read) {
        if (!snap.exists) { out.push({ code: 'missing' }); continue; }
        const payslip = { ...snap.data(), id };
        const result = plan.planSalaryPayable(payslip, batch, defaults.get(payslip.employeeId) || null, ctx);
        if (!result.queue) { out.push({ code: result.code }); continue; }
        tx.set(db.collection(queueCol(batch.subsidiaryId)).doc(result.id), { id: result.id, ...result.doc });
        tx.update(ref, { expenditureQueueId: result.id, updatedAt: at });
        out.push({ code: 'queued', id: result.id, verified: result.doc.payment.destinationVerified });
      }
      return out;
    });
    for (const r of done) {
      counts[r.code] += 1;
      if (r.code === 'queued') { queuedIds.push(r.id); if (!r.verified) counts.unverified += 1; }
    }
  }

  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(batchRef);
    const current = fresh.data();
    const moving = current.status === 'approved';
    tx.update(batchRef, {
      ...(queuedIds.length ? { expenditureQueueIds: fieldValue.arrayUnion(...queuedIds) } : {}),
      disbursementQueuedAt: at,
      disbursementQueuedBy: actor.uid,
      ...(moving ? {
        status: 'processing_payment',
        statusHistory: fieldValue.arrayUnion({
          status: 'processing_payment', timestamp: at, userId: actor.uid, userName: actor.name || '',
          notes: `Sent ${queuedIds.length} payment(s) to finance`,
        }),
      } : {}),
      updatedAt: at,
      version: fieldValue.increment(1),
    });
    appendEvent({
      tx, db, eventType: 'PayrollDisbursementQueued', aggregateType: 'PayrollBatch', aggregateId: batchRef.id,
      emittedByUserId: actor.uid,
      payload: { batchId: batchRef.id, subsidiaryId: batch.subsidiaryId, period: plan.periodOf(batch.year, batch.month), queued: counts.queued, unverified: counts.unverified },
    });
  });

  return { batchId: batchRef.id, companyId: batch.subsidiaryId, queuedIds, counts };
}

async function generateConsultantFees({ db, input, actor, at, appendEvent }) {
  const year = Number(input.year);
  const month = Number(input.month);
  plan.assertPeriod(year, month);
  const only = input.subsidiaryId ? docId(input.subsidiaryId, 'subsidiaryId') : null;
  const snap = await db.collection(EMPLOYEES).where('employmentType', '==', 'consultant').get();
  const defaults = await defaultMethods(db);
  const ctx = { uid: actor.uid, now: at };
  const created = [];
  const existing = [];
  const skipped = [];

  for (const d of snap.docs) {
    const employee = { ...d.data(), id: d.id };
    if (only && employee.subsidiaryId !== only) continue;
    const paySnap = await db.collection(EMPLOYEE_PAY_COLLECTION).doc(d.id).get();
    const result = plan.planConsultantFee(employee, year, month, { ...ctx, payRecord: paySnap.exists ? paySnap.data() : null });
    if (!result.mint) { skipped.push({ employeeId: d.id, code: result.code, reason: result.reason }); continue; }
    const body = plan.withDefaultMethod(result.doc, defaults.get(d.id) || null);
    const ref = db.collection(queueCol(body.companyId)).doc(result.id);
    const made = await db.runTransaction(async (tx) => {
      const have = await tx.get(ref);
      if (have.exists) return false;
      tx.set(ref, { id: result.id, ...body });
      appendEvent({
        tx, db, eventType: 'ConsultantFeeRaised', aggregateType: 'Employee', aggregateId: d.id, emittedByUserId: actor.uid,
        payload: { employeeId: d.id, subsidiaryId: body.subsidiaryId, period: body.feePeriod, expenditureId: result.id },
      });
      return true;
    });
    (made ? created : existing).push({ employeeId: d.id, expenditureId: result.id, companyId: body.companyId });
  }
  return { period: plan.periodOf(year, month), created, existing, skipped };
}

async function recordRemittance({ db, input, actor, at, appendEvent }) {
  const result = plan.planRemittance(input, { uid: actor.uid, now: at });
  const ref = db.collection(REMITTANCES).doc(result.id);
  await db.runTransaction(async (tx) => {
    const have = await tx.get(ref);
    if (have.exists) throw new plan.FinanceRefusal('wrong_state', 'That remittance is already recorded for the period.');
    tx.set(ref, { id: result.id, ...result.doc, createdByName: actor.name || null });
    appendEvent({
      tx, db, eventType: 'PayrollRemittanceRecorded', aggregateType: 'PayrollRemittance', aggregateId: result.id, emittedByUserId: actor.uid,
      payload: { remittanceId: result.id, subsidiaryId: result.doc.subsidiaryId, period: result.doc.period, taxType: result.doc.taxType },
    });
  });
  return { remittanceId: result.id };
}

const FINANCE_HANDLERS = { queueDisbursements, generateConsultantFees, recordRemittance };

async function runPayrollFinanceAction({
  db, auth, data, now = () => new Date(), fieldValue = admin.firestore.FieldValue,
  assertAuth = payrollActor, appendEvent = appendDomainEvent,
}) {
  const input = data || {};
  const action = String(input.action || '');
  if (!Object.prototype.hasOwnProperty.call(FINANCE_HANDLERS, action)) throw new HttpsError('invalid-argument', 'Unknown payroll action.');
  const actor = await assertAuth(auth, FINANCE_ACTIONS[action]);
  try {
    return { action, ...(await FINANCE_HANDLERS[action]({ db, input, actor, at: now(), fieldValue, appendEvent })) };
  } catch (err) {
    throw asHttps(err);
  }
}

exports.runPayeePaymentMethodAction = runPayeePaymentMethodAction;
exports.runPayrollFinanceAction = runPayrollFinanceAction;
exports.payeePaymentMethodAction = onCall(OPTIONS, (request) => runPayeePaymentMethodAction({
  db: admin.firestore(), auth: request.auth, data: request.data,
}));
exports.payrollFinanceAction = onCall({ ...OPTIONS, timeoutSeconds: 120 }, (request) => runPayrollFinanceAction({
  db: admin.firestore(), auth: request.auth, data: request.data,
}));
