/**
 * What the public website's forms accept and what an enquiry becomes. Pure:
 * ../websiteEnquiry.js does the reads and writes. Ported from DawinOS
 * lib/websiteFormPlan.js; an enquiry becomes a `crm_leads` lead and an in-app notice,
 * because ZeusOS has no outbound email yet.
 */

'use strict';

const crypto = require('node:crypto');

/**
 * The site's addresses, on the public form endpoints only. The first two are the
 * Hosting site scripts/website-publish/setup.sh creates; the others are the
 * public domain. Change them here when the domain is settled.
 */
const WEBSITE_ORIGINS = Object.freeze([
  'https://zeus-group-website.web.app',
  'https://zeus-group-website.firebaseapp.com',
  'https://zeusgroup.co.ug',
  'https://www.zeusgroup.co.ug',
]);
const SETTINGS_PATH = 'systemSettings/websiteForms';
const ENQUIRIES_COLLECTION = 'website_enquiries';
const LEADS_COLLECTION = 'crm_leads';
const PARENT_ORG_ID = 'zeus-group';
const APP_ORIGIN = 'https://zeusos.web.app';
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMITS = Object.freeze({ enquiry: 10, application: 5 });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The enquiry form's brand key, to the canonical id brand-scoped data uses. */
const COMPANIES = Object.freeze({
  group: { subsidiaryId: 'zeus-group', tag: 'Zeus Group' },
  'zeus-the-agency': { subsidiaryId: 'zeus-the-agency', tag: 'Zeus The Agency' },
  'zeus-digital': { subsidiaryId: 'zeus-digital', tag: 'Zeus Digital' },
  labyrinth: { subsidiaryId: 'labyrinth', tag: 'Labyrinth' },
  'odd-gorilla': { subsidiaryId: 'odd-gorilla', tag: 'Odd Gorilla' },
  'house-of-zeus': { subsidiaryId: 'house-of-zeus', tag: 'House of Zeus' },
});

const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** A value that lands in an email subject stays on one line. */
const oneLine = (v) => v.replace(/[\r\n]+/g, ' ');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** The address a request came from, as a hash: nothing here needs to know who it was. */
function rateKey(form, ip) {
  return `${form}_${sha(`${form}\n${ip || 'unknown'}`).slice(0, 40)}`;
}

/** One more request against the stored window, and whether it is allowed. */
function planRateLimit({ form, stored, nowMs }) {
  const limit = RATE_LIMITS[form];
  const open = stored && nowMs - stored.windowStartMs < RATE_WINDOW_MS;
  const count = open ? stored.count + 1 : 1;
  return {
    allowed: count <= limit,
    patch: { count, windowStartMs: open ? stored.windowStartMs : nowMs, expiresAtMs: nowMs + 2 * RATE_WINDOW_MS },
  };
}

/** Why a form's fields cannot be accepted, or the cleaned enquiry. A bot's honeypot is not an error to it. */
function parseEnquiry(fields) {
  if (clean(fields.website, 500)) return { ignored: true };
  const name = oneLine(clean(fields.name, 200));
  const email = clean(fields.email, 254).toLowerCase();
  const company = COMPANIES[clean(fields.company, 30)] ? clean(fields.company, 30) : null;
  if (!name) return { error: 'name is required' };
  if (!EMAIL.test(email)) return { error: 'a full email address is required' };
  if (!company) return { error: 'choose a brand' };
  return {
    enquiry: {
      name,
      email,
      company,
      organisation: oneLine(clean(fields.organisation, 200)),
      phone: oneLine(clean(fields.phone, 40)),
      message: clean(fields.message, 5000),
    },
  };
}

/** The same message from the same person on the same day is one enquiry, however often it is sent. */
function enquiryKey(enquiry, nowMs) {
  const day = new Date(nowMs + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return sha([enquiry.email, enquiry.company, enquiry.message, day].join('\n')).slice(0, 32);
}

/** The enquiry as it was received, kept whatever happens to the lead. */
function planEnquiryRecord(enquiry, { key, now }) {
  return { ...enquiry, subsidiaryId: COMPANIES[enquiry.company].subsidiaryId, leadId: null, receivedAt: now };
}

const leadIdFor = (key) => `lead_web_${key}`;

/**
 * The lead, in the shape src/modules/crm/types/lead.types.ts reads. `owner` is the
 * triage owner named in Website settings; without one the lead is unowned and
 * every parent-org principal is told.
 */
function planEnquiryLead(enquiry, { key, owner, now }) {
  const { subsidiaryId, tag } = COMPANIES[enquiry.company];
  return {
    name: enquiry.organisation || enquiry.name,
    contactName: enquiry.name,
    contactEmail: enquiry.email,
    ...(enquiry.phone ? { contactPhone: enquiry.phone } : {}),
    source: 'INBOUND',
    stage: 'PROSPECT',
    currency: 'UGX',
    orgId: PARENT_ORG_ID,
    ...(owner ? { ownerUserId: owner.uid } : {}),
    notes: enquiry.message,
    tags: ['website-enquiry', `brand:${subsidiaryId}`],
    interestedBrandId: subsidiaryId,
    enquiryId: key,
    nextActionLabel: `Reply to the website enquiry for ${tag}`,
    createdBy: 'group-website-form',
    createdAt: now,
    updatedAt: now,
  };
}

/** The first row of the lead's history: what the visitor wrote. */
function planEnquiryActivity(enquiry, { leadId, now }) {
  const { tag } = COMPANIES[enquiry.company];
  return {
    leadId,
    kind: 'NOTE',
    summary: `Website enquiry for ${tag}`,
    detail: enquiry.message || '(No message.)',
    performedBy: 'group-website-form',
    performedAt: now,
    createdAt: now,
  };
}

function enquiryNotice(enquiry, { leadId }) {
  const { tag } = COMPANIES[enquiry.company];
  return {
    type: 'website_enquiry',
    title: `Website enquiry from ${enquiry.name}`,
    message: `${tag}: ${enquiry.message.slice(0, 200) || '(No message.)'}`,
    module: 'crm',
    actionUrl: `/crm/${leadId}`,
    priority: 'high',
  };
}

module.exports = {
  COMPANIES,
  APP_ORIGIN,
  ENQUIRIES_COLLECTION,
  LEADS_COLLECTION,
  PARENT_ORG_ID,
  EMAIL,
  RATE_LIMITS,
  RATE_WINDOW_MS,
  SETTINGS_PATH,
  WEBSITE_ORIGINS,
  clean,
  enquiryNotice,
  leadIdFor,
  enquiryKey,
  oneLine,
  parseEnquiry,
  planEnquiryActivity,
  planEnquiryLead,
  planEnquiryRecord,
  planRateLimit,
  rateKey,
};
