/**
 * Website content policy — what may be submitted, who may approve it, and what
 * publishing and unpublishing change. Pure: no reads, no writes, no clock.
 *
 * `website_content/{id}` holds the frozen published copy (`published`), the only
 * thing the public site is built from. Drafts and history sit in its `versions`
 * subcollection. Callers: ../websiteContent.js. Ported from DawinOS lib/websiteContentPlan.js.
 */

'use strict';

const SECTIONS = require('./websiteSections.json');

const CONTENT_TYPES = Object.freeze(['template', 'company', 'project', 'package', 'figure', 'person', 'role', 'download', 'settings']);

/** The group and its five brands, spelled as src/core/settings/types.ts spells them. */
const COMPANY_IDS = Object.freeze(['zeus-group', 'zeus-the-agency', 'zeus-digital', 'labyrinth', 'odd-gorilla', 'house-of-zeus']);

/** What a version's `data` must carry before anyone can be asked to approve it. */
const REQUIRED_FIELDS = Object.freeze({
  template: ['pageKey'],
  company: ['headline', 'intro'],
  project: ['meta'],
  // A price is public, so it must say which costing it rests on. costingRef stays in ZeusOS.
  package: ['family', 'summary', 'priceUsd', 'unit', 'costingRef'],
  // A figure is typed, not live, so it must say where the number came from.
  figure: ['value', 'label', 'source', 'asOf'],
  // A named person is published only with their consent on record.
  person: ['role', 'consentRecordedBy', 'consentDate'],
  role: ['place', 'employmentType', 'summary'],
  download: ['label', 'sourcePath'],
  settings: ['key'],
});

const PRICE = /^[1-9]\d{0,11}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

class WebsiteContentRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WebsiteContentRefusal';
    this.code = code;
  }
}

function refuse(code, message) {
  throw new WebsiteContentRefusal(code, message);
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';

const isFilled = (v) => (Array.isArray(v) ? v.length > 0 : isText(v));

/** The fields of one section or block that must be filled. */
function missingFields(fields, values, where, problems) {
  for (const field of fields) {
    if (field.required && !isFilled(values[field.key])) problems.push(`${where}: ${field.label} is required.`);
  }
}

/**
 * Everything wrong with a page's sections. A locked section carries a live form or
 * a notice the site depends on, so it can be reworded but not dropped or hidden.
 */
function templateProblems(data) {
  const page = SECTIONS.pages[data.pageKey];
  if (!page) return [`Unknown page: ${data.pageKey}.`];
  const sections = Array.isArray(data.sections) ? data.sections : [];
  const problems = [];
  const ids = new Set();
  for (const section of sections) {
    const type = SECTIONS.types[section && section.type];
    if (!type) {
      problems.push(`Unknown section type: ${section && section.type}.`);
      continue;
    }
    if (!type.pages.includes(data.pageKey)) problems.push(`${type.label} cannot be used on ${page.label}.`);
    if (!isText(section.id) || ids.has(section.id)) problems.push(`${type.label} needs its own id.`);
    ids.add(section.id);
    missingFields(type.settings, section.settings || {}, type.label, problems);
    const blocks = Array.isArray(section.blocks) ? section.blocks : [];
    if (type.blocks) {
      if (blocks.length < (type.blocks.min || 0)) problems.push(`${type.label} needs at least ${type.blocks.min} ${type.blocks.label.toLowerCase()}.`);
      blocks.forEach((block, i) => missingFields(type.blocks.fields, block || {}, `${type.label}, ${type.blocks.label.toLowerCase()} ${i + 1}`, problems));
    }
  }
  for (const [key, type] of Object.entries(SECTIONS.types)) {
    if (!type.locked || !type.pages.includes(data.pageKey)) continue;
    const present = sections.filter((s) => s && s.type === key);
    if (!present.length) problems.push(`${type.label} must stay on ${page.label}.`);
    if (present.some((s) => s.hidden)) problems.push(`${type.label} cannot be hidden.`);
  }
  return problems;
}

/** Every item a page's sections link to, as `{id, type, where}`. */
function templateRefs(data) {
  const refs = [];
  const collect = (fields, values, where) => {
    for (const field of fields) {
      if (field.kind === 'ref' && isText(values[field.key])) refs.push({ id: values[field.key], type: field.refType, where: `${where}: ${field.label}` });
    }
  };
  for (const section of Array.isArray(data.sections) ? data.sections : []) {
    const type = SECTIONS.types[section && section.type];
    if (!type) continue;
    collect(type.settings, section.settings || {}, type.label);
    if (type.blocks) (section.blocks || []).forEach((block) => collect(type.blocks.fields, block || {}, type.label));
  }
  return refs;
}

/** What is wrong with those links, given the items they name (`id` → head, or undefined). */
function refProblems(refs, heads) {
  const problems = [];
  for (const ref of refs) {
    const head = heads[ref.id];
    if (!head) problems.push(`${ref.where} links to something that no longer exists.`);
    else if (head.type !== ref.type) problems.push(`${ref.where} must link to a ${ref.type}.`);
    else if (!head.published) problems.push(`${ref.where} links to "${head.title}", which is not published yet.`);
  }
  return problems;
}

/** Everything wrong with a version's content, in words an editor can act on. */
function contentProblems(type, title, data) {
  if (!CONTENT_TYPES.includes(type)) return [`Unknown content type: ${type}.`];
  const problems = [];
  if (!isText(title)) problems.push('A title is required.');
  const fields = data && typeof data === 'object' ? data : {};
  for (const field of REQUIRED_FIELDS[type]) {
    if (!isText(fields[field])) problems.push(`${field} is required.`);
  }
  if (type === 'template') problems.push(...templateProblems(fields));
  if (type === 'package') {
    for (const key of ['priceUsd', 'priceUgx', 'priceKes']) {
      if (isText(fields[key]) && !PRICE.test(fields[key].trim())) problems.push(`${key} must be a whole number with no commas or currency, for example 450.`);
    }
    if (!Array.isArray(fields.items) || !fields.items.some(isText)) problems.push('List at least one thing the package includes.');
  }
  if (type === 'role' && fields.closes != null && !ISO_DATE.test(String(fields.closes))) {
    problems.push('closes must be a date (YYYY-MM-DD), or empty when no date is set.');
  }
  return problems;
}

/** Everyone who shaped this version. None of them may approve it. */
function contributorsOf(version) {
  return new Set(
    [version.createdBy, version.updatedBy, version.submittedBy, ...(Array.isArray(version.editorUids) ? version.editorUids : [])]
      .filter(Boolean),
  );
}

function assertExists(head, version) {
  if (!head) refuse('not_found', 'That content does not exist.');
  if (!version) refuse('not_found', 'That version does not exist.');
}

/** A page has one template, so its id comes from the page, never from a new document. */
function templateContentId(pageKey) {
  if (!SECTIONS.pages[pageKey]) refuse('invalid', `Unknown page: ${pageKey}.`);
  return `page--${pageKey}`;
}

/**
 * Saving a draft: a new item, a new version of an item, or an edit to a draft.
 * The caller supplies the new ids. Type and company are fixed once an item
 * exists. Every editor is kept, because none of them may later approve it.
 */
function planSaveDraft({ head, version, input, contentId, versionId, isNewVersion, actor, at }) {
  if (!isText(input.title)) refuse('invalid', 'A title is required.');
  const data = input.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) refuse('invalid', 'Content data is required.');
  const title = input.title.trim();
  const note = isText(input.note) ? input.note.trim() : null;

  let headWrite;
  if (!head) {
    if (input.contentId) refuse('not_found', 'That content does not exist.');
    if (!CONTENT_TYPES.includes(input.type)) refuse('invalid', `Unknown content type: ${input.type}.`);
    if (!COMPANY_IDS.includes(input.companyId)) refuse('invalid', `Unknown company: ${input.companyId}.`);
    headWrite = { type: input.type, companyId: input.companyId, status: 'draft', title, createdBy: actor.uid, createdAt: at, updatedBy: actor.uid, updatedAt: at };
  } else {
    if (head.source && head.source.positionId) refuse('wrong_state', 'This advert comes from a job position. Change it in HR.');
    if (head.source && head.source.employeeId) refuse('wrong_state', 'This person comes from a staff profile. Change it in HR.');
    headWrite = { title, updatedBy: actor.uid, updatedAt: at };
  }

  let versionWrite;
  if (isNewVersion) {
    versionWrite = { status: 'draft', title, data, note, basedOnVersionId: input.basedOnVersionId || null, createdBy: actor.uid, createdAt: at, updatedBy: actor.uid, updatedAt: at, editorUids: [actor.uid] };
  } else {
    if (!version) refuse('not_found', 'That version does not exist.');
    if (version.status !== 'draft') refuse('wrong_state', 'Only a draft can be edited. Start a new version instead.');
    const editors = Array.isArray(version.editorUids) ? version.editorUids : [];
    versionWrite = { title, data, note, updatedBy: actor.uid, updatedAt: at, editorUids: editors.includes(actor.uid) ? editors : [...editors, actor.uid] };
  }
  return { contentId, versionId, headWrite, versionWrite };
}

/** A draft is discarded by someone who worked on it, or an admin. Other states are kept as history. */
function planDiscardDraft({ head, version, actor }) {
  assertExists(head, version);
  if (version.status !== 'draft') refuse('wrong_state', 'Only a draft can be discarded.');
  if (!actor.isAdmin && !contributorsOf(version).has(actor.uid)) {
    refuse('not_allowed', 'Only someone who worked on this draft can discard it.');
  }
  return { deleteVersion: true };
}

function allProblems(head, version, refHeads) {
  const problems = contentProblems(head.type, version.title, version.data);
  if (head.type === 'template') problems.push(...refProblems(templateRefs(version.data || {}), refHeads));
  return problems;
}

function planSubmit({ head, version, versionId, actor, at, refHeads = {} }) {
  assertExists(head, version);
  if (version.status !== 'draft') refuse('wrong_state', 'Only a draft can be submitted.');
  if (head.pendingVersionId) refuse('wrong_state', 'Another version is already awaiting approval.');
  const problems = allProblems(head, version, refHeads);
  if (problems.length) refuse('invalid', problems.join(' '));
  return {
    versionPatch: { status: 'submitted', submittedBy: actor.uid, submittedByName: actor.name, submittedAt: at },
    headPatch: { pendingVersionId: versionId },
  };
}

function planReject({ head, version, versionId, actor, at, reason }) {
  assertExists(head, version);
  if (head.pendingVersionId !== versionId || version.status !== 'submitted') {
    refuse('wrong_state', 'That version is not awaiting approval.');
  }
  if (!isText(reason)) refuse('invalid', 'A reason is required to send a version back.');
  return {
    versionPatch: { status: 'rejected', decidedBy: actor.uid, decidedByName: actor.name, decidedAt: at, decisionReason: reason.trim() },
    headPatch: { pendingVersionId: null },
    supersededVersionId: null,
  };
}

/**
 * The exception to a second person: the one approver an admin names in Website
 * settings (`systemSettings/websiteForms.advertApproverUid`), on a job's advert,
 * a staff profile or a page layout. Everything else always needs two people.
 */
function isCeoException(head, actor, advertApproverUid) {
  if (!advertApproverUid || actor.uid !== advertApproverUid) return false;
  if (head.type === 'template') return true;
  if (head.type === 'role') return Boolean(head.source?.positionId);
  return head.type === 'person' && Boolean(head.source?.employeeId);
}

function planApprove({ head, version, versionId, actor, at, refHeads = {}, advertApproverUid = null }) {
  assertExists(head, version);
  if (head.pendingVersionId !== versionId || version.status !== 'submitted') {
    refuse('wrong_state', 'That version is not awaiting approval.');
  }
  const own = contributorsOf(version).has(actor.uid);
  if (own && !isCeoException(head, actor, advertApproverUid)) {
    refuse('self_approval', 'You worked on this version, so someone else must approve it.');
  }
  const problems = allProblems(head, version, refHeads);
  if (problems.length) refuse('invalid', problems.join(' '));

  const versionNumber = (Number(head.latestVersion) || 0) + 1;
  return {
    versionPatch: { status: 'published', versionNumber, decidedBy: actor.uid, decidedByName: actor.name, decidedAt: at, ...(own ? { selfApprovedAs: 'named_approver' } : {}) },
    headPatch: {
      status: 'published',
      pendingVersionId: null,
      latestVersion: versionNumber,
      published: {
        versionId,
        versionNumber,
        title: version.title,
        data: version.data,
        submittedBy: version.submittedBy,
        approvedBy: actor.uid,
        approvedByName: actor.name,
        approvedAt: at,
      },
    },
    supersededVersionId: head.published ? head.published.versionId : null,
  };
}

function planUnpublish({ head, actor, at, reason }) {
  if (!head) refuse('not_found', 'That content does not exist.');
  if (!head.published) refuse('wrong_state', 'That content is not published.');
  if (!isText(reason)) refuse('invalid', 'A reason is required to unpublish.');
  const { versionId, versionNumber } = head.published;
  return {
    withdrawnVersionId: versionId,
    versionPatch: { status: 'withdrawn', withdrawnBy: actor.uid, withdrawnByName: actor.name, withdrawnAt: at, withdrawnReason: reason.trim() },
    headPatch: {
      status: 'unpublished',
      published: null,
      unpublished: { versionId, versionNumber, by: actor.uid, byName: actor.name, at, reason: reason.trim() },
    },
  };
}

module.exports = {
  CONTENT_TYPES,
  COMPANY_IDS,
  REQUIRED_FIELDS,
  WebsiteContentRefusal,
  contentProblems,
  refProblems,
  templateContentId,
  templateProblems,
  templateRefs,
  contributorsOf,
  isCeoException,
  planSaveDraft,
  planDiscardDraft,
  planSubmit,
  planApprove,
  planReject,
  planUnpublish,
};
