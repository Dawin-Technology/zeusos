/**
 * What an HR staff profile (`employees/{id}.websiteProfile`) means for the group
 * website. Going on or changing goes to a person for approval, like all public
 * content; coming off is immediate, because consent must not wait on a reviewer.
 * Pure: ../websitePersonSync.js does the reads and writes.
 *
 * Ported from DawinOS lib/groupWebsitePersonPlan.js and the shared half of
 * integrations/shopify/teamMemberPlan.js. ZeusOS has one public site, so the one
 * switch is `showOnWebsite`.
 */

'use strict';

const AUTHOR = 'system:website-profile';
const COMPANY_IDS = new Set(['zeus-group', 'zeus-the-agency', 'zeus-digital', 'labyrinth', 'odd-gorilla', 'house-of-zeus']);
// Still on the payroll. Everyone else (suspended, terminated, resigned, retired) comes off.
const PUBLISHABLE_STATUSES = new Set(['active', 'probation', 'on_leave', 'notice_period']);
// The fields the website reads. Any other employee write (payroll, leave, our own state stamp) is ignored.
const WATCHED_KEYS = ['websiteProfile', 'firstName', 'lastName', 'preferredName', 'employmentStatus', 'subsidiaryId', 'isDeleted'];

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const personIdFor = (employeeId) => `person--${employeeId}`;
const companyOf = (employee) => (COMPANY_IDS.has(employee.subsidiaryId) ? employee.subsidiaryId : 'zeus-group');

/** What the website shows, with HR fallbacks for the optional overrides. */
function profileContent(e) {
  const p = e.websiteProfile || {};
  const first = str(e.preferredName) || str(e.firstName);
  const sortOrder = Number.isInteger(p.sortOrder) && p.sortOrder >= 1 && p.sortOrder <= 30 ? p.sortOrder : undefined;
  return {
    name: str(p.displayName) || [first, str(e.lastName)].filter(Boolean).join(' '),
    role: str(p.role) || str(e.position && e.position.title),
    bio: str(p.bio) || undefined,
    tier: p.tier === 'leadership' ? 'leadership' : 'team',
    sortOrder,
    profileUrl: /^https?:\/\//i.test(str(p.profileUrl)) ? str(p.profileUrl) : undefined,
    portraitUrl: /^https:\/\//i.test(str(p.portraitUrl)) ? str(p.portraitUrl) : undefined,
  };
}

/** Should this person be on the website right now? Consent fails closed: it must be explicitly true. */
function profileDecision(e) {
  if (!e || e.isDeleted) return { publish: false, reason: 'employee deleted' };
  const p = e.websiteProfile || {};
  if (p.consentGiven !== true) return { publish: false, reason: 'consent not recorded' };
  if (p.showOnWebsite !== true) return { publish: false, reason: 'not shown on the website' };
  if (!PUBLISHABLE_STATUSES.has(e.employmentStatus)) return { publish: false, reason: `employment status ${e.employmentStatus || 'unknown'}` };
  const { name, role } = profileContent(e);
  if (!name || !role) return { publish: false, reason: 'name and role are required' };
  return { publish: true };
}

const toDay = (ts) => {
  if (typeof ts === 'string') return /^\d{4}-\d{2}-\d{2}/.test(ts) ? ts.slice(0, 10) : null;
  const ms = ts && typeof ts.toMillis === 'function' ? ts.toMillis() : null;
  return ms ? new Date(ms).toISOString().slice(0, 10) : null;
};

/** The `person` content the site builds from. */
function personContent(employee, employeeId) {
  const c = profileContent(employee);
  const p = employee.websiteProfile;
  const data = {
    role: c.role,
    tier: c.tier,
    employeeId,
    consentRecordedBy: str(p.consentRecordedByName) || str(p.consentRecordedBy) || 'Recorded on the staff profile',
    consentDate: toDay(p.consentRecordedAt) || '',
  };
  if (c.bio) data.bio = c.bio;
  if (c.portraitUrl) data.image = c.portraitUrl;
  if (c.profileUrl) data.profileUrl = c.profileUrl;
  if (c.sortOrder) data.order = String(c.sortOrder);
  return { title: c.name, data };
}

const sorted = (o) => Object.keys(o || {}).sort().map((k) => [k, o[k]]);
const sameContent = (a, b) => Boolean(a) && Boolean(b) && a.title === b.title && JSON.stringify(sorted(a.data)) === JSON.stringify(sorted(b.data));

/**
 * What to do for this employee. `head` is the person item; `open` is its pending and
 * draft versions, as `{id, status, title, data}`.
 *
 * @returns {{action:'none'}|{action:'remove',reason:string,closeVersionIds:string[]}|
 *   {action:'submit',content:object,companyId:string,closeVersionIds:string[]}}
 */
function planPersonSync({ employee, employeeId, head, open }) {
  const closeVersionIds = open.map((v) => v.id);
  const decision = profileDecision(employee);
  if (!decision.publish) {
    if (!head || head.source?.employeeId !== employeeId) return { action: 'none' };
    if (!head.published && !closeVersionIds.length) return { action: 'none' };
    return { action: 'remove', reason: decision.reason, closeVersionIds };
  }
  const content = personContent(employee, employeeId);
  const pending = open.find((v) => v.status === 'submitted');
  if (pending ? sameContent(pending, content) : sameContent(head && head.published, content)) return { action: 'none' };
  return { action: 'submit', content, companyId: companyOf(employee), closeVersionIds };
}

/** Where a person stands on the website, copied onto the employee for the HR card. */
function websiteStateOf(head) {
  if (head && head.published) return head.pendingVersionId ? 'live_change_pending' : 'live';
  if (head && head.pendingVersionId) return 'pending';
  return 'none';
}

function websiteRelevantChange(before, after) {
  if (!before || !after) return true;
  for (const k of WATCHED_KEYS) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) return true;
  }
  const t = (d) => (d.position && d.position.title) || null;
  return t(before) !== t(after);
}

module.exports = { AUTHOR, companyOf, personContent, personIdFor, planPersonSync, profileContent, profileDecision, websiteRelevantChange, websiteStateOf };
