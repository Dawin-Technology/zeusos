/**
 * Who currently holds a role profile — ONE reader for `role_assignment`
 * (DawinOS TECH-DEL-2026-0044).
 *
 * The collection is singular: `assignEmployeeToRole` / `endRoleAssignment`
 * (hr-central/role-profiles.js) write `role_assignment/{id}` and the rules
 * block is `match /role_assignment/{id}`. Two readers had it as
 * `role_assignments`, so role-profile notices and pinned approvers found
 * nobody. Every server reader goes through this module now.
 *
 * "Current" = status 'active' AND effectiveFrom ≤ today AND (no effectiveTo
 * OR effectiveTo ≥ today), dates compared as YYYY-MM-DD on the East Africa
 * clock. A dated assignment that has lapsed no longer routes work even if
 * nobody pressed End.
 */

const ROLE_ASSIGNMENT_COLLECTION = 'role_assignment';

/** Today as YYYY-MM-DD in Africa/Nairobi (EAT, UTC+3, no DST). */
function eatToday(now = new Date()) {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function dayOf(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return eatToday(value);
  if (typeof value.toDate === 'function') return eatToday(value.toDate());
  if (typeof value.seconds === 'number') return eatToday(new Date(value.seconds * 1000));
  return null;
}

/** PURE. */
function isAssignmentCurrent(assignment, today) {
  if (!assignment || assignment.status !== 'active') return false;
  const from = dayOf(assignment.effectiveFrom);
  const to = dayOf(assignment.effectiveTo);
  if (from && from > today) return false;
  if (to && to < today) return false;
  return true;
}

/**
 * Current assignments, optionally for one role profile.
 * @returns {Promise<Array<object>>} docs with their id
 */
async function loadCurrentRoleAssignments(db, { roleProfileId = null, now = new Date() } = {}) {
  let q = db.collection(ROLE_ASSIGNMENT_COLLECTION).where('status', '==', 'active');
  if (roleProfileId) q = q.where('roleProfileId', '==', roleProfileId);
  const snap = await q.get();
  const today = eatToday(now);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((a) => isAssignmentCurrent(a, today));
}

module.exports = {
  ROLE_ASSIGNMENT_COLLECTION,
  eatToday,
  isAssignmentCurrent,
  loadCurrentRoleAssignments,
};
