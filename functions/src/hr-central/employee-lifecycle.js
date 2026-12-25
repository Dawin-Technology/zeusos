/**
 * `employeeLifecycleAction`: the one writer of an employee's standing.
 *
 *   changeStatus           confirm probation, suspend, put on notice, end employment
 *   reinstate              bring a leaver back on the same record, as a new stint
 *   transfer               promotion / move, optionally with a new basic salary
 *   recordFinalSettlement  what to settle on a leaver's last payslip
 *
 * Rules give clients no write to `employmentStatus`, `employmentPeriods` or the
 * termination fields, so these changes cannot be made any other way. Every
 * action runs in one transaction: the employee, its audit entries, a manager's
 * direct-report count and the outbox event land together or not at all.
 * Decisions live in lib/employeeLifecyclePlan.js. HR is run by the parent org,
 * like role profiles and careers. See docs/HR_PORT.md.
 */

'use strict';

const admin = require('firebase-admin');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { ALLOWED_ORIGINS } = require('../config/cors');
const { assertStaffCaller } = require('../auth/staffGate');
const { assertParentOrgPrincipal } = require('../assignment/lib/auth');
const { appendDomainEvent } = require('../platform/outbox');
const plan = require('./lib/employeeLifecyclePlan');
const { EMPLOYEE_PAY_COLLECTION } = require('./lib/employeePay');

if (!admin.apps.length) admin.initializeApp();

const OPTIONS = { region: 'europe-west1', cors: ALLOWED_ORIGINS, memory: '256MiB' };
const EMPLOYEES = 'employees';
const REFUSALS = { not_found: 'not-found', invalid: 'invalid-argument', wrong_state: 'failed-precondition' };
const ACTION_LABELS = {
  changeStatus: 'change an employee’s status',
  reinstate: 'reinstate an employee',
  transfer: 'promote or transfer an employee',
  recordFinalSettlement: 'record a final settlement',
};

async function hrActor(auth, action) {
  await assertStaffCaller(auth, action);
  await assertParentOrgPrincipal(auth);
  return { uid: auth.uid };
}

/** Firestore refuses `undefined`; drop it wherever a planner left it. */
function withoutUndefined(value) {
  if (Array.isArray(value)) return value.map(withoutUndefined);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, withoutUndefined(v)]));
  }
  return value;
}

async function runEmployeeLifecycleAction({
  db,
  auth,
  data,
  fieldValue = admin.firestore.FieldValue,
  now = () => new Date(),
  assertAuth = hrActor,
  appendEvent = appendDomainEvent,
}) {
  const input = data || {};
  const action = String(input.action || '');
  const planner = Object.prototype.hasOwnProperty.call(plan.PLANNERS, action) ? plan.PLANNERS[action] : null;
  if (!planner) throw new HttpsError('invalid-argument', 'Unknown employee action.');
  const actor = await assertAuth(auth, ACTION_LABELS[action]);

  const employeeId = String(input.employeeId || '');
  if (!employeeId || employeeId.includes('/')) throw new HttpsError('invalid-argument', 'employeeId is required.');
  const ref = db.collection(EMPLOYEES).doc(employeeId);
  const at = now();

  try {
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().isDeleted === true) throw new plan.LifecycleRefusal('not_found', 'That employee was not found.');
      const employee = { ...snap.data(), id: employeeId };
      // Pay is kept off the readable employee record (lib/employeePay.js).
      const payRef = db.collection(EMPLOYEE_PAY_COLLECTION).doc(employeeId);
      const paySnap = await tx.get(payRef);
      const payRecord = paySnap.exists ? paySnap.data() : null;
      const result = planner(employee, input, { now: at, performedBy: actor.uid, payRecord });

      // A manager's count moves with the report. All reads before any write.
      const managers = [];
      for (const delta of result.managerDeltas || []) {
        const managerRef = db.collection(EMPLOYEES).doc(delta.employeeId);
        const managerSnap = await tx.get(managerRef);
        if (managerSnap.exists) managers.push({ ref: managerRef, delta: delta.delta });
        else if (delta.delta > 0) throw new plan.LifecycleRefusal('invalid', 'The new manager was not found.');
      }

      tx.update(ref, {
        ...withoutUndefined(result.updates),
        ...Object.fromEntries(result.clearFields.map((field) => [field, fieldValue.delete()])),
        updatedBy: actor.uid,
        updatedAt: at,
      });
      if (result.pay) {
        tx.set(payRef, { ...result.pay, employeeId, updatedBy: actor.uid, updatedAt: at }, { merge: true });
      }
      for (const manager of managers) {
        tx.update(manager.ref, { 'position.directReports': fieldValue.increment(manager.delta) });
      }
      for (const audit of result.audits) {
        const auditRef = db.collection(`${EMPLOYEES}/${employeeId}/audit`).doc();
        tx.set(auditRef, withoutUndefined({ id: auditRef.id, ...audit, changedBy: actor.uid, changedAt: at }));
      }
      appendEvent({
        tx,
        db,
        eventType: result.event.eventType,
        aggregateType: 'Employee',
        aggregateId: employeeId,
        emittedByUserId: actor.uid,
        payload: {
          employeeId,
          employeeNumber: employee.employeeNumber || null,
          subsidiaryId: employee.subsidiaryId || null,
          ...result.event.payload,
        },
      });
      return { employeeId, action, employmentStatus: result.updates.employmentStatus || employee.employmentStatus };
    });
  } catch (err) {
    if (err instanceof plan.LifecycleRefusal) throw new HttpsError(REFUSALS[err.code] || 'failed-precondition', err.message, { reason: err.code });
    throw err;
  }
}

exports.runEmployeeLifecycleAction = runEmployeeLifecycleAction;
exports.employeeLifecycleAction = onCall(OPTIONS, (request) => runEmployeeLifecycleAction({
  db: admin.firestore(),
  auth: request.auth,
  data: request.data,
}));
