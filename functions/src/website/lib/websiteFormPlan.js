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
  'https://zeusgroup-web.web.app',
  'https://zeusgroup-web.firebaseapp.com',
  'https://zeusgroup.co.ug',
  'https://www.zeusgroup.co.ug',
  'https://zeusgroup.org',
  'https://www.zeusgroup.org',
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

/** The countries the form offers, to the code a lead is tagged with. */
const COUNTRY_CODES = Object.freeze({ Uganda: 'UG', Kenya: 'KE', Tanzania: 'TZ', Rwanda: 'RW' });
const CURRENCIES = Object.freeze(['USD', 'UGX', 'KES']);
const ENQUIRY_ID = /^[A-Za-z0-9.-]{8,64}$/;
const CONTENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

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

/**
 * The two-step form's answers beyond a name and a message. It is known by its
 * `enquiryId`, which the page makes once and repeats on every retry; a form
 * without one is the older, shorter kind and has no brief.
 */
function parseBrief(fields) {
  const enquiryId = clean(fields.enquiryId, 100);
  if (!ENQUIRY_ID.test(enquiryId)) return null;
  const text = (key, max) => oneLine(clean(fields[key], max)) || null;
  const noticeVersion = text('noticeVersion', 40);
  const packageId = clean(fields.packageId, 100);
  return {
    enquiryId,
    page: text('page', 60),
    services: clean(fields.services, 400).split('\n').map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 8),
    country: text('country', 40),
    budget: text('budget', 40),
    package: CONTENT_ID.test(packageId) ? {
      id: packageId,
      currency: CURRENCIES.includes(fields.packageCurrency) ? fields.packageCurrency : 'USD',
      // What the visitor's page said. Only the browser vouches for it: see confirmPackage.
      shown: { name: text('packageName', 100), price: text('packagePrice', 60), version: text('packageVersion', 20) },
    } : null,
    replyConsent: { given: fields.replyConsent === 'yes', noticeVersion },
    marketingConsent: { given: fields.marketingConsent === 'yes', noticeVersion },
  };
}

const PRICE_FIELDS = Object.freeze({ USD: 'priceUsd', UGX: 'priceUgx', KES: 'priceKes' });

/**
 * The chosen package against what is published now (`head` is its website_content
 * document, or undefined). `matches` is false when the page the visitor read was
 * out of date or altered, so nobody quotes from the browser's figure unchecked.
 */
function confirmPackage(chosen, head) {
  const live = head && head.type === 'package' && head.published;
  if (!live) return { ...chosen, published: null, matches: false };
  const price = String(live.data[PRICE_FIELDS[chosen.currency]] || '');
  const digits = (v) => String(v || '').replace(/\D/g, '');
  return {
    ...chosen,
    published: { name: live.title, versionNumber: live.versionNumber, price: price || null, unit: live.data.unit || null },
    matches: Boolean(price) && chosen.shown.version === String(live.versionNumber) && digits(chosen.shown.price) === digits(price),
  };
}

/** The brief as lines a person reads, on the lead and in its history. */
function describeEnquiry(enquiry) {
  const { brief } = enquiry;
  if (!brief) return enquiry.message;
  const p = brief.package;
  const lines = [
    brief.services.length && `Needs: ${brief.services.join(', ')}`,
    brief.country && `Country: ${brief.country}`,
    brief.budget && `Budget: ${brief.budget}`,
    p && `Package: ${p.published ? p.published.name : p.shown.name || p.id}, shown to them as ${p.shown.price || 'no price'}`,
    p && p.matches === false && 'Check the package price before quoting: it does not match the one published now.',
    !enquiry.email && 'Gave a phone number only.',
    brief.marketingConsent.given && 'Agreed to marketing emails.',
  ].filter(Boolean);
  return [enquiry.message, lines.join('\n')].filter(Boolean).join('\n\n');
}

/** Why a form's fields cannot be accepted, or the cleaned enquiry. A bot's honeypot is not an error to it. */
function parseEnquiry(fields) {
  if (clean(fields.website, 500)) return { ignored: true };
  const name = oneLine(clean(fields.name, 200));
  const email = clean(fields.email, 254).toLowerCase();
  const company = COMPANIES[clean(fields.company, 30)] ? clean(fields.company, 30) : null;
  if (!name) return { error: 'name is required' };
  const phone = oneLine(clean(fields.phone, 40));
  if (email ? !EMAIL.test(email) : phone.replace(/\D/g, '').length < 9) {
    return { error: 'a full email address or phone number is required' };
  }
  if (!company) return { error: 'choose a brand' };
  const brief = parseBrief(fields);
  if (brief && !brief.replyConsent.given) return { error: 'consent to reply is required' };
  return {
    enquiry: {
      name,
      email,
      company,
      organisation: oneLine(clean(fields.organisation, 200)),
      phone,
      message: clean(fields.message, 5000),
      ...(brief ? { brief } : {}),
    },
  };
}

/** The same message from the same person on the same day is one enquiry, however often it is sent. */
function enquiryKey(enquiry, nowMs) {
  // The page's own id makes a retry one enquiry on any day. The answers count too, so
  // sending again after changing them is never mistaken for a repeat and lost.
  if (enquiry.brief) return sha(JSON.stringify(enquiry)).slice(0, 32);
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
  const { brief } = enquiry;
  const country = brief && COUNTRY_CODES[brief.country];
  return {
    name: enquiry.organisation || enquiry.name,
    contactName: enquiry.name,
    ...(enquiry.email ? { contactEmail: enquiry.email } : {}),
    ...(enquiry.phone ? { contactPhone: enquiry.phone } : {}),
    source: 'INBOUND',
    stage: 'PROSPECT',
    currency: (brief && brief.package && brief.package.currency) || 'UGX',
    orgId: PARENT_ORG_ID,
    ...(owner ? { ownerUserId: owner.uid } : {}),
    notes: describeEnquiry(enquiry),
    tags: ['website-enquiry', `brand:${subsidiaryId}`, ...(country ? [`country:${country}`] : []), ...(brief && brief.package ? ['package'] : [])],
    ...(brief ? { website: brief } : {}),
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
    detail: describeEnquiry(enquiry) || '(No message.)',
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
    message: `${tag}: ${describeEnquiry(enquiry).slice(0, 200) || '(No message.)'}`,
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
  confirmPackage,
  describeEnquiry,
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
