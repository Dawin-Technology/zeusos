/**
 * Job positions: what a position must hold, how its status moves, what its careers
 * advert says, and what an application's link to it is. Pure:
 * ../job-positions.js does the reads and writes.
 *
 * HR owns the position; the advert is a copy that goes through the website's approval.
 * Going on or changing waits for a second person. Coming off is immediate, because a
 * job with no vacancy must not stay advertised while it waits for a reviewer.
 *
 * Ported from DawinOS lib/jobPositionPlan.js. Left behind: the role library, the
 * AI advert writer and its [To confirm] gaps, and the wording review. A position
 * may name a `role_profiles` id, which is stored and not checked here.
 */

'use strict';

const AUTHOR = 'system:job-position';
const STATUSES = Object.freeze(['draft', 'open', 'closed', 'filled']);
const MOVES = Object.freeze({ draft: ['open', 'closed'], open: ['closed', 'filled'], closed: ['open'], filled: [] });
const COMPANY_CODES = Object.freeze({
  'zeus-group': 'ZG',
  'zeus-the-agency': 'ZTA',
  'zeus-digital': 'ZD',
  labyrinth: 'LAB',
  'odd-gorilla': 'OG',
  'house-of-zeus': 'HOZ',
});
const REQUIRED_TO_OPEN = Object.freeze([['title', 'Title'], ['place', 'Location'], ['employmentType', 'Type'], ['summary', 'Summary']]);
const ID = /^[A-Za-z0-9_-]+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

class JobPositionRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'JobPositionRefusal';
    this.code = code;
  }
}
const refuse = (code, message) => {
  throw new JobPositionRefusal(code, message);
};

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const lines = (v) => (Array.isArray(v) ? v.map((l) => text(l, 500)).filter(Boolean).slice(0, 30) : []);

/** The fields a caller may set. Status, number and counts are the server's. */
function cleanInput(input) {
  const companyId = text(input.companyId, 40);
  if (!COMPANY_CODES[companyId]) refuse('invalid', 'Choose a brand.');
  const title = text(input.title, 200);
  if (!title) refuse('invalid', 'A title is required.');
  const closes = text(input.closes, 10);
  if (closes && !ISO_DATE.test(closes)) refuse('invalid', 'The closing date must be a date.');
  const openings = Number(input.openings ?? 1);
  if (!Number.isInteger(openings) || openings < 1 || openings > 500) refuse('invalid', 'Openings must be a whole number of at least 1.');
  const manager = input.hiringManager && text(input.hiringManager.id, 128)
    ? { id: text(input.hiringManager.id, 128), name: text(input.hiringManager.name, 200) }
    : null;
  const roleProfileId = text(input.roleProfileId, 128);
  if (roleProfileId && !ID.test(roleProfileId)) refuse('invalid', 'That is not a role profile.');
  return {
    title,
    roleProfileId: roleProfileId || null,
    companyId,
    department: text(input.department, 200),
    place: text(input.place, 200),
    employmentType: text(input.employmentType, 80),
    openings,
    hiringManager: manager,
    closes: closes || null,
    summary: text(input.summary, 4000),
    do: lines(input.do),
    qualifications: lines(input.qualifications),
    bring: lines(input.bring),
    linkLabel: text(input.linkLabel, 120),
    prompt: text(input.prompt, 200),
  };
}

function missingToOpen(position) {
  return REQUIRED_TO_OPEN.filter(([key]) => !text(position[key], 4000)).map(([, label]) => label);
}

/** A saved edit. A filled position is a record of what happened, so it no longer changes. */
function planSave({ existing, input, actor, at }) {
  const fields = cleanInput(input);
  if (!existing) {
    return { ...fields, status: 'draft', postOnWebsite: false, advertState: 'none', applicationCount: 0, createdBy: actor.uid, createdAt: at, updatedBy: actor.uid, updatedAt: at };
  }
  if (existing.status === 'filled') refuse('wrong_state', 'A filled position can no longer be edited.');
  if (existing.status === 'open') {
    const missing = missingToOpen(fields);
    if (missing.length) refuse('invalid', `An open position needs: ${missing.join(', ')}.`);
  }
  if (fields.companyId !== existing.companyId) refuse('invalid', 'The brand cannot change once a position has a number.');
  return { ...fields, updatedBy: actor.uid, updatedAt: at };
}

function planStatus({ existing, next, actor, at }) {
  if (!existing) refuse('not_found', 'That position does not exist.');
  if (!STATUSES.includes(next)) refuse('invalid', `Unknown status: ${next}.`);
  if (!(MOVES[existing.status] || []).includes(next)) refuse('wrong_state', `A position that is ${existing.status} cannot become ${next}.`);
  if (next === 'open') {
    const missing = missingToOpen(existing);
    if (missing.length) refuse('invalid', `Before opening, add: ${missing.join(', ')}.`);
  }
  return { status: next, updatedBy: actor.uid, updatedAt: at };
}

function planPost({ existing, post, actor, at }) {
  if (!existing) refuse('not_found', 'That position does not exist.');
  if (post && existing.status !== 'open') refuse('wrong_state', 'Open the position before posting it.');
  return { postOnWebsite: Boolean(post), updatedBy: actor.uid, updatedAt: at };
}

function positionNumber(companyId, year, sequence) {
  return `JOB-${COMPANY_CODES[companyId]}-${year}-${String(sequence).padStart(3, '0')}`;
}

const advertIdFor = (positionId) => `role--${positionId}`;

/** What the careers page says, in the shape of the website's `role` content. */
function advertContent(position, positionId) {
  const data = { place: position.place, employmentType: position.employmentType, summary: position.summary, positionId };
  if (position.closes) data.closes = position.closes;
  if (position.do?.length) data.do = position.do;
  if (position.qualifications?.length) data.qualifications = position.qualifications;
  if (position.bring?.length) data.bring = position.bring;
  if (position.linkLabel) data.linkLabel = position.linkLabel;
  if (position.prompt) data.prompt = position.prompt;
  return { title: position.title, data };
}

const sorted = (o) => Object.keys(o || {}).sort().map((k) => [k, o[k]]);
const sameContent = (a, b) => Boolean(a) && Boolean(b) && a.title === b.title && JSON.stringify(sorted(a.data)) === JSON.stringify(sorted(b.data));

/**
 * What to do about the advert. `head` is the role item; `open` its pending and draft
 * versions. A missing position means it was deleted.
 */
function planAdvertSync({ position, positionId, head, open }) {
  const closeVersionIds = open.map((v) => v.id);
  if (!position || position.status !== 'open' || position.postOnWebsite !== true) {
    if (!head || (!head.published && !closeVersionIds.length)) return { action: 'none' };
    const reason = !position ? 'position deleted' : position.postOnWebsite !== true ? 'taken off the website' : `position ${position.status}`;
    return { action: 'remove', reason, closeVersionIds };
  }
  const content = advertContent(position, positionId);
  const pending = open.find((v) => v.status === 'submitted');
  if (pending ? sameContent(pending, content) : sameContent(head && head.published, content)) return { action: 'none' };
  return { action: 'submit', content, companyId: position.companyId, closeVersionIds };
}

/** What HR's list shows about the advert, from the website's record of it. */
function advertStateOf(head) {
  if (head?.published) return head.pendingVersionId ? 'live_change_pending' : 'live';
  if (head?.pendingVersionId) return 'pending';
  return 'none';
}

const pendingVersionOf = (head) => head?.pendingVersionId || null;

/** A position past its closing date, in East Africa's calendar, closes itself. */
function isPastClosing(position, nowMs) {
  const today = new Date(nowMs + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return position.status === 'open' && Boolean(position.closes) && position.closes < today;
}

/**
 * The link an application carries. Taken from the record, never from the form, and
 * never a reason to refuse: an applicant's CV is not lost over a stale page.
 */
function applicationLink(positionId, position) {
  if (!positionId || !ID.test(positionId) || !position || position.status === 'draft') return { positionId: null, positionNumber: null };
  return {
    positionId,
    positionNumber: position.number,
    roleTitle: position.title,
    receivedAfterClose: position.status !== 'open',
  };
}

/** Moving an application by hand: the fields to write and the counts to change. */
function planRelink({ application, positionId, position, actor, at }) {
  if (!application) refuse('not_found', 'That application has gone.');
  const from = application.positionId || null;
  const to = positionId || null;
  if (to && !position) refuse('not_found', 'That position does not exist.');
  if (to && position.status === 'draft') refuse('wrong_state', 'Open the position before linking applications to it.');
  if (from === to) return { unchanged: true };
  return {
    patch: {
      positionId: to,
      positionNumber: to ? position.number : null,
      ...(to ? { roleTitle: position.title } : {}),
      linkedBy: actor.uid,
      linkedAt: at,
    },
    decrement: from,
    increment: to,
  };
}

module.exports = {
  AUTHOR,
  COMPANY_CODES,
  JobPositionRefusal,
  STATUSES,
  advertContent,
  advertIdFor,
  advertStateOf,
  applicationLink,
  isPastClosing,
  pendingVersionOf,
  planAdvertSync,
  planPost,
  planRelink,
  planSave,
  planStatus,
  positionNumber,
};
