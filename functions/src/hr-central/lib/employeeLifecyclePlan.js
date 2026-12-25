/**
 * Employee lifecycle decisions: status change, reinstatement, promotion or
 * transfer, and the final-settlement instruction. Pure: no Firestore, no clock.
 * Each planner takes the stored employee and the caller's input and returns the
 * fields to write, or throws a LifecycleRefusal the callable turns into an
 * HttpsError. Dates in the returned updates are JS Dates (the Admin SDK stores
 * them as Timestamps); stored values pass through untouched.
 *
 * Two rules run through all of it:
 *   - Leaving closes the open stint in `employmentPeriods`; coming back opens a
 *     NEW one. Nothing here ever edits a stint that has ended, because payroll
 *     reads those dates to decide which months a person was on the books.
 *   - Terminal statuses stay terminal. The only way back is reinstatement, with
 *     a return date, a reason and a decision on whether prior service counts.
 *
 * The client mirror of the reinstatement checks is
 * src/modules/hr-central/utils/reinstatement.ts (dialog preview only).
 * Ported from DawinOS hr-central/services/employee.service.ts.
 */

'use strict';

const { payOf, legacyPayPaths } = require('./employeePay');

const STATUSES = ['active', 'probation', 'suspended', 'notice_period', 'on_leave', 'terminated', 'resigned', 'retired'];
const TERMINAL_STATUSES = ['terminated', 'resigned', 'retired'];
const TERMINATION_REASONS = ['resignation', 'dismissal', 'redundancy', 'contract_end', 'retirement', 'death', 'mutual_agreement', 'abandonment', 'medical', 'other'];
const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'part_time', 'casual', 'intern', 'consultant'];
const TRANSFER_TYPES = ['promotion', 'lateral_move', 'demotion', 'relocation'];
const SERVICE_CONTINUITY = ['continuous', 'break_in_service'];

/** Lockstep with VALID_STATUS_TRANSITIONS in src/modules/hr-central/config/employee.constants.ts. */
const VALID_STATUS_TRANSITIONS = {
  probation: ['active', 'terminated', 'resigned'],
  active: ['suspended', 'notice_period', 'on_leave', 'terminated', 'resigned', 'retired'],
  suspended: ['active', 'terminated', 'resigned'],
  notice_period: ['terminated', 'resigned'],
  on_leave: ['active', 'terminated', 'resigned'],
  terminated: [],
  resigned: [],
  retired: [],
};

/** Notice days by employment type when the caller gives none. */
const NOTICE_DAYS = { permanent: 30, contract: 14, probation: 7, part_time: 14, casual: 1, intern: 7, consultant: 30 };

/** The five delivery brands plus the parent: where a person can be employed. */
const COMPANY_IDS = ['zeus-group', 'zeus-the-agency', 'zeus-digital', 'labyrinth', 'odd-gorilla', 'house-of-zeus'];

class LifecycleRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'LifecycleRefusal';
    this.code = code;
  }
}

const refuse = (code, message) => { throw new LifecycleRefusal(code, message); };

/** A Date from a Date, Timestamp, `{seconds}` map, ISO string or millis; null when unusable. */
function toDateOrNull(value) {
  if (value === null || value === undefined) return null;
  let date;
  if (value instanceof Date) date = value;
  else if (typeof value === 'string' || typeof value === 'number') date = new Date(value);
  else if (typeof value === 'object') {
    if (typeof value.toDate === 'function') {
      try { date = value.toDate(); } catch (_) { /* fall through */ }
    }
    const seconds = typeof value.seconds === 'number' ? value.seconds : value._seconds;
    if ((!date || Number.isNaN(date.getTime())) && typeof seconds === 'number') date = new Date(seconds * 1000);
  }
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function text(value, { field, min = 0, max = 2000, required = false }) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) {
    if (required) refuse('invalid', `${field} is required.`);
    return '';
  }
  if (s.length < min) refuse('invalid', `${field} must be at least ${min} characters.`);
  if (s.length > max) refuse('invalid', `${field} must be at most ${max} characters.`);
  return s;
}

function dateInput(value, field, { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) refuse('invalid', `${field} is required.`);
    return null;
  }
  const d = typeof value === 'string' ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) refuse('invalid', `${field} is not a valid date.`);
  return d;
}

function oneOf(value, list, field, { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) refuse('invalid', `${field} is required.`);
    return undefined;
  }
  if (!list.includes(value)) refuse('invalid', `${field} is not a recognised value.`);
  return value;
}

function money(value, field) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) refuse('invalid', `${field} must be a positive amount.`);
  return Math.round(value);
}

const isClosed = (period) => !!(period && (period.endDate || period.exitDate));

/**
 * The periods array with the open stint closed. An employee who has never left
 * carries no array, so the stint being finished is materialised from
 * `employmentDates.joiningDate`, which is still right at this moment.
 */
function closeCurrentEmploymentPeriod(employee, close) {
  const existing = employee.employmentPeriods;
  const periods = Array.isArray(existing) && existing.length > 0
    ? [...existing]
    : [{ id: 'period-1', ...(employee.employmentDates && employee.employmentDates.joiningDate ? { startDate: employee.employmentDates.joiningDate } : {}) }];

  // Only an open stint is closed: re-closing an ended one would overwrite its dates.
  if (isClosed(periods[periods.length - 1])) {
    periods.push({ id: `period-${periods.length + 1}`, startDate: close.endDate });
  }
  const target = periods[periods.length - 1];
  periods[periods.length - 1] = {
    ...target,
    endStatus: close.endStatus,
    endDate: close.endDate,
    exitDate: close.exitDate,
    ...(close.endReason ? { endReason: close.endReason } : {}),
    ...(close.endNotes ? { endNotes: close.endNotes } : {}),
  };
  return periods;
}

function planStatusChange(employee, input) {
  const newStatus = oneOf(input.newStatus, STATUSES, 'New status');
  const effectiveDate = dateInput(input.effectiveDate, 'Effective date');
  const reason = text(input.reason, { field: 'Reason', min: 10, max: 500, required: true });
  const notes = text(input.notes, { field: 'Notes' });
  const from = employee.employmentStatus;

  const allowed = VALID_STATUS_TRANSITIONS[from] || [];
  if (!allowed.includes(newStatus)) {
    refuse('wrong_state', TERMINAL_STATUSES.includes(from)
      ? 'This person has left. Bring them back with Reinstate, which records the return date.'
      : `A ${String(from).replace(/_/g, ' ')} employee cannot be moved to ${newStatus.replace(/_/g, ' ')}.`);
  }

  const dates = employee.employmentDates || {};
  const updates = { employmentStatus: newStatus };
  const audit = { action: 'status_changed', field: 'employmentStatus', oldValue: from, newValue: newStatus, reason, effectiveDate };

  if (newStatus === 'active' && from === 'probation') {
    updates.employmentType = 'permanent';
    updates.employmentDates = { ...dates, confirmationDate: effectiveDate };
  } else if (newStatus === 'notice_period') {
    const days = input.noticePeriodDays === undefined || input.noticePeriodDays === null
      ? (NOTICE_DAYS[employee.employmentType] || 30)
      : Number(input.noticePeriodDays);
    if (!Number.isFinite(days) || days < 0 || days > 180) refuse('invalid', 'Notice period must be between 0 and 180 days.');
    const exit = new Date(effectiveDate.getTime());
    exit.setDate(exit.getDate() + days);
    updates.employmentDates = { ...dates, noticeDate: effectiveDate, exitDate: exit };
  } else if (TERMINAL_STATUSES.includes(newStatus)) {
    const terminationReason = oneOf(input.terminationReason, TERMINATION_REASONS, 'Reason for leaving');
    const lastWorkingDate = dateInput(input.lastWorkingDate, 'Last working day', { required: false }) || effectiveDate;
    if (lastWorkingDate.getTime() > effectiveDate.getTime()) refuse('invalid', 'The last working day cannot be after the exit date.');
    updates.terminationReason = terminationReason;
    if (notes) updates.terminationNotes = notes;
    updates.employmentDates = { ...dates, exitDate: effectiveDate, lastWorkingDate };
    updates.employmentPeriods = closeCurrentEmploymentPeriod(employee, {
      endStatus: newStatus,
      endDate: lastWorkingDate,
      exitDate: effectiveDate,
      endReason: terminationReason,
      endNotes: notes,
    });
    if (employee.systemAccess) updates.systemAccess = { ...employee.systemAccess, isActive: false };
  } else if (newStatus === 'suspended' && employee.systemAccess) {
    updates.systemAccess = { ...employee.systemAccess, isActive: false };
  }

  return {
    updates,
    clearFields: [],
    audits: [audit],
    event: {
      eventType: 'EmployeeStatusChanged',
      payload: {
        previousStatus: from,
        newStatus,
        effectiveDate: effectiveDate.toISOString(),
        ...(updates.terminationReason ? { terminationReason: updates.terminationReason } : {}),
        left: TERMINAL_STATUSES.includes(newStatus),
      },
    },
  };
}

/** The day the stint that just ended finished, or null when nothing says. */
function lastWorkingDayOf(employee) {
  const dates = employee.employmentDates || {};
  const fromDates = toDateOrNull(dates.lastWorkingDate || dates.exitDate);
  const periods = employee.employmentPeriods;
  if (Array.isArray(periods) && periods.length > 0) {
    const last = periods[periods.length - 1];
    return toDateOrNull(last.endDate || last.exitDate) || fromDates;
  }
  return fromDates;
}

/** The stored periods with the ended stint recorded (materialised for pre-history leavers). */
function archiveClosedPeriods(employee) {
  const dates = employee.employmentDates || {};
  const close = (period) => {
    const closed = { ...period, endStatus: employee.employmentStatus };
    const endDate = dates.lastWorkingDate || dates.exitDate;
    if (endDate) closed.endDate = endDate;
    if (dates.exitDate) closed.exitDate = dates.exitDate;
    if (employee.terminationReason) closed.endReason = employee.terminationReason;
    if (employee.terminationNotes) closed.endNotes = employee.terminationNotes;
    return closed;
  };
  const stored = employee.employmentPeriods;
  if (Array.isArray(stored) && stored.length > 0) {
    const periods = [...stored];
    if (!isClosed(periods[periods.length - 1])) periods[periods.length - 1] = close(periods[periods.length - 1]);
    return periods;
  }
  return [close({ id: 'period-1', ...(dates.joiningDate ? { startDate: dates.joiningDate } : {}) })];
}

function planReinstatement(employee, input, context) {
  const from = employee.employmentStatus;
  if (!TERMINAL_STATUSES.includes(from)) {
    refuse('wrong_state', `Only someone who has left can be reinstated (this person is ${String(from).replace(/_/g, ' ')}).`);
  }
  const reinstatementDate = dateInput(input.reinstatementDate, 'Return date');
  const newStatus = oneOf(input.newStatus, ['active', 'probation'], 'Status on return');
  const serviceContinuity = oneOf(input.serviceContinuity, SERVICE_CONTINUITY, 'Service continuity');
  const reason = text(input.reason, { field: 'Reason', min: 10, max: 500, required: true });
  const employmentType = oneOf(input.employmentType, EMPLOYMENT_TYPES, 'Employment type', { required: false }) || employee.employmentType;

  // A return on or before the exit would make two stints claim the same days.
  const lastDay = lastWorkingDayOf(employee);
  if (lastDay && reinstatementDate.getTime() <= lastDay.getTime()) {
    refuse('invalid', `The return date must be after the last working day (${lastDay.toISOString().slice(0, 10)}).`);
  }

  const periods = archiveClosedPeriods(employee);
  const newPeriod = {
    id: `period-${periods.length + 1}`,
    startDate: reinstatementDate,
    reinstatement: {
      reinstatedAt: context.now,
      reinstatedBy: context.performedBy,
      reason,
      serviceContinuity,
      previousStatus: from,
    },
  };

  // Tenure reads joiningDate: the first-ever start when service is continuous,
  // the return date on a break. Proration reads the periods, so neither choice
  // can misprice a payslip.
  const dates = employee.employmentDates || {};
  const originalJoining = (periods[0] && periods[0].startDate) || dates.joiningDate;
  const joiningDate = serviceContinuity === 'continuous' ? originalJoining : reinstatementDate;
  const { exitDate: _exit, lastWorkingDate: _last, noticeDate: _notice, ...keptDates } = dates;

  const updates = {
    employmentStatus: newStatus,
    employmentType,
    employmentPeriods: [...periods, newPeriod],
    employmentDates: {
      ...keptDates,
      ...(joiningDate ? { joiningDate } : {}),
      ...(newStatus === 'probation' ? { probationStartDate: reinstatementDate } : {}),
    },
  };
  // Access is its own decision: a login comes back only when the caller asks.
  if (input.restoreSystemAccess === true && employee.systemAccess) {
    updates.systemAccess = { ...employee.systemAccess, isActive: true };
  }
  const audits = [{
    action: 'status_changed',
    field: 'employmentStatus',
    oldValue: from,
    newValue: newStatus,
    reason: `Reinstated (${serviceContinuity === 'continuous' ? 'continuous service' : 'break in service'}): ${reason}`,
    effectiveDate: reinstatementDate,
  }];
  let pay = null;
  if (input.basicSalary !== undefined && input.basicSalary !== null) {
    pay = planBasicSalary(employee, money(input.basicSalary, 'Basic salary'), context && context.payRecord);
    audits.push({ action: 'updated', field: 'customFields.basicSalary', oldValue: pay.oldBasicSalary, newValue: pay.newBasicSalary, reason: `Reinstatement: ${reason}`, effectiveDate: reinstatementDate });
  }

  return {
    updates,
    clearFields: ['terminationReason', 'terminationNotes', ...(pay ? pay.clearFields : [])],
    pay: pay ? pay.record : null,
    audits,
    event: {
      eventType: 'EmployeeReinstated',
      payload: {
        previousStatus: from,
        newStatus,
        reinstatementDate: reinstatementDate.toISOString(),
        serviceContinuity,
        systemAccessRestored: !!updates.systemAccess,
      },
    },
  };
}

/**
 * A new basic salary. Pay lives in `employee_pay/{id}` (lib/employeePay.js);
 * gross stays basic plus every allowance. Any pay still on the employee's
 * `customFields` is deleted in the same write, so it never comes back there.
 */
function planBasicSalary(employee, newBasicSalary, payRecord) {
  const current = payOf(payRecord, employee);
  const allowances = current.grossSalary - current.basicSalary;
  return {
    oldBasicSalary: current.basicSalary,
    newBasicSalary,
    record: { ...current, basicSalary: newBasicSalary, grossSalary: newBasicSalary + allowances },
    clearFields: legacyPayPaths(employee),
  };
}

function planTransfer(employee, input, context) {
  if (TERMINAL_STATUSES.includes(employee.employmentStatus)) {
    refuse('wrong_state', 'This person has left. Reinstate them before changing their position.');
  }
  const transferType = oneOf(input.transferType, TRANSFER_TYPES, 'Type of change');
  const effectiveDate = dateInput(input.effectiveDate, 'Effective date');
  const reason = text(input.reason, { field: 'Reason', min: 10, max: 500, required: true });
  const newTitle = text(input.newTitle, { field: 'New title', min: 2, max: 100 });
  const newDepartmentId = text(input.newDepartmentId, { field: 'Department', max: 60 });
  const newLocation = text(input.newLocation, { field: 'Location', max: 100 });
  const newGradeLevel = text(input.newGradeLevel, { field: 'Grade', max: 20 });
  const newSubsidiaryId = oneOf(input.newSubsidiaryId, COMPANY_IDS, 'Company', { required: false });
  const reportingGiven = typeof input.newReportingTo === 'string';
  const newReportingTo = reportingGiven ? input.newReportingTo.trim() : undefined;
  if (reportingGiven && newReportingTo.includes('/')) refuse('invalid', 'Manager is not a valid employee.');
  if (reportingGiven && newReportingTo === employee.id) refuse('invalid', 'Nobody reports to themselves.');
  const salaryChange = input.salaryChange && typeof input.salaryChange === 'object' ? input.salaryChange : null;

  if (!newTitle && !newDepartmentId && !newLocation && !newGradeLevel && !newSubsidiaryId && !reportingGiven && !salaryChange) {
    refuse('invalid', 'Say what is changing: title, department, company, manager, location, grade or pay.');
  }

  const oldPosition = { ...(employee.position || {}) };
  const position = { ...oldPosition };
  if (newTitle) position.title = newTitle;
  if (newDepartmentId) position.departmentId = newDepartmentId;
  if (reportingGiven) {
    if (newReportingTo) position.reportingTo = newReportingTo;
    else delete position.reportingTo;
  }
  if (newLocation) position.location = newLocation;
  if (newGradeLevel) position.gradeLevel = newGradeLevel;

  const dates = { ...(employee.employmentDates || {}) };
  if (transferType === 'promotion') dates.lastPromotionDate = effectiveDate;

  const updates = { position, employmentDates: dates };
  if (newSubsidiaryId) updates.subsidiaryId = newSubsidiaryId;
  const audits = [{ action: 'updated', field: 'position', oldValue: oldPosition, newValue: position, reason: `${transferType}: ${reason}`, effectiveDate }];

  let pay = null;
  if (salaryChange) {
    const changeReason = text(salaryChange.changeReason, { field: 'Reason for the pay change', min: 10, max: 500, required: true });
    pay = planBasicSalary(employee, money(salaryChange.newBaseSalary, 'New basic salary'), context && context.payRecord);
    updates.employmentDates = { ...updates.employmentDates, lastSalaryReviewDate: effectiveDate };
    // Its own entry, keyed on the field, so "what was this person paid on date X" can be answered.
    audits.push({ action: 'updated', field: 'customFields.basicSalary', oldValue: pay.oldBasicSalary, newValue: pay.newBasicSalary, reason: `${transferType}: ${changeReason}`, effectiveDate });
  }

  const oldManager = oldPosition.reportingTo || null;
  const newManager = position.reportingTo || null;
  return {
    updates,
    clearFields: pay ? pay.clearFields : [],
    pay: pay ? pay.record : null,
    audits,
    managerDeltas: oldManager === newManager ? [] : [
      ...(oldManager ? [{ employeeId: oldManager, delta: -1 }] : []),
      ...(newManager ? [{ employeeId: newManager, delta: 1 }] : []),
    ],
    event: {
      eventType: 'EmployeeTransferred',
      payload: {
        transferType,
        effectiveDate: effectiveDate.toISOString(),
        oldTitle: oldPosition.title || null,
        newTitle: position.title || null,
        oldDepartmentId: oldPosition.departmentId || null,
        newDepartmentId: position.departmentId || null,
        oldSubsidiaryId: employee.subsidiaryId || null,
        newSubsidiaryId: newSubsidiaryId || employee.subsidiaryId || null,
        payChanged: !!pay,
      },
    },
  };
}

/**
 * The final-settlement INSTRUCTION for a stint that has ended: days of leave to
 * pay out and whether outstanding advances are recovered in full. Only inputs
 * are stored; the money is worked out on the payslip from the salary then in
 * force. Absent days mean "not decided", which is not the same as 0.
 */
function planFinalSettlement(employee, input, context) {
  const periods = Array.isArray(employee.employmentPeriods) ? [...employee.employmentPeriods] : [];
  if (periods.length === 0) refuse('wrong_state', 'This person has no recorded exit to settle.');

  let index = -1;
  if (input.periodId) {
    index = periods.findIndex((p) => p && p.id === input.periodId);
    if (index < 0) refuse('not_found', 'That employment period was not found.');
    if (!isClosed(periods[index])) refuse('wrong_state', 'That employment period is still open.');
  } else {
    for (let i = periods.length - 1; i >= 0; i--) {
      if (isClosed(periods[i])) { index = i; break; }
    }
    if (index < 0) refuse('wrong_state', 'There is no exit to settle: this person has not left.');
  }

  const daysGiven = input.leaveDaysToEncash !== undefined && input.leaveDaysToEncash !== null;
  const days = daysGiven ? Number(input.leaveDaysToEncash) : null;
  if (daysGiven && (!Number.isFinite(days) || days < 0 || days > 365)) refuse('invalid', 'Leave days to pay out must be between 0 and 365.');
  const notes = text(input.notes, { field: 'Notes' });

  const previous = periods[index].finalSettlement || null;
  const finalSettlement = {
    ...(daysGiven ? { leaveDaysToEncash: days } : {}),
    recoverBalancesInFull: input.recoverBalancesInFull !== false,
    ...(notes ? { notes } : {}),
    enteredBy: context.performedBy,
    enteredAt: context.now,
  };
  periods[index] = { ...periods[index], finalSettlement };

  return {
    updates: { employmentPeriods: periods },
    clearFields: [],
    audits: [{
      action: 'updated',
      field: 'finalSettlement',
      oldValue: previous ? { leaveDaysToEncash: previous.leaveDaysToEncash ?? null, recoverBalancesInFull: previous.recoverBalancesInFull ?? null } : null,
      newValue: { leaveDaysToEncash: daysGiven ? days : null, recoverBalancesInFull: finalSettlement.recoverBalancesInFull },
      reason: daysGiven ? `Final settlement: ${days} leave day(s) to pay out` : 'Final settlement recorded without leave days',
    }],
    event: {
      eventType: 'EmployeeFinalSettlementRecorded',
      payload: { periodId: periods[index].id, leaveDaysDecided: daysGiven, recoverBalancesInFull: finalSettlement.recoverBalancesInFull },
    },
  };
}

const PLANNERS = {
  changeStatus: planStatusChange,
  reinstate: planReinstatement,
  transfer: planTransfer,
  recordFinalSettlement: planFinalSettlement,
};

/** Fields no client may write on an employee: lockstep with `employeeProtectedKeys()` in firestore.rules. */
const PROTECTED_EMPLOYEE_FIELDS = ['employmentStatus', 'employmentPeriods', 'terminationReason', 'terminationNotes'];

module.exports = {
  LifecycleRefusal,
  PLANNERS,
  STATUSES,
  TERMINAL_STATUSES,
  VALID_STATUS_TRANSITIONS,
  COMPANY_IDS,
  PROTECTED_EMPLOYEE_FIELDS,
  toDateOrNull,
  closeCurrentEmploymentPeriod,
  planStatusChange,
  planReinstatement,
  planTransfer,
  planFinalSettlement,
};
