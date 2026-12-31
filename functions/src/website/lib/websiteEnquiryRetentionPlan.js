/**
 * When a website enquiry is deleted, and what is left of it. Pure:
 * ../websiteEnquiryRetention.js does the reads and writes. The website's privacy
 * notice makes this promise, so change the two together.
 */

'use strict';

const { deleteAfterMs } = require('./websiteApplicationPlan');

/** Months after the last contact. There is no default: until an admin chooses, nothing is deleted. */
const RETENTION_CHOICES = Object.freeze([6, 12, 24, 36]);
/** Talking to the person. A note, a task or a stage change is our own work, and does not extend the period. */
const CONTACT_KINDS = Object.freeze(['CALL', 'EMAIL', 'MEETING']);

/** Past PROSPECT, where every enquiry starts, it is a deal. */
const DEAL_STAGES = Object.freeze(['QUALIFIED', 'PITCH', 'WON']);

const SHORTEST_MONTH_MS = 28 * 24 * 60 * 60 * 1000;

function enquiryRetentionMonths(settings) {
  const months = settings?.enquiryRetentionMonths;
  return RETENTION_CHOICES.includes(months) ? months : null;
}

/** Firestore Timestamp, Date or ISO string, as milliseconds; NaN when it is none of them. */
function toMs(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return typeof value === 'string' ? Date.parse(value) : NaN;
}

/** When they wrote to us, or the last call, email or meeting since. NaN when no date can be read. */
function lastContactMs(enquiry, activities, nowMs) {
  const contacts = activities.filter((a) => CONTACT_KINDS.includes(a.kind)).map((a) => {
    const held = toMs(a.performedAt);
    // A date still to come, or mistyped, counts from the day it was logged.
    return held <= nowMs ? held : toMs(a.createdAt);
  });
  return Math.max(toMs(enquiry.receivedAt), ...contacts);
}

/** Whether it ever became a deal: one lost or moved back since still counts, from its history. */
function becameDeal(lead, activities) {
  if (!lead) return false;
  return Boolean(lead.convertedClientId) || DEAL_STAGES.includes(lead.stage)
    || activities.some((a) => a.kind === 'STAGE_CHANGE' && (DEAL_STAGES.includes(a.stageTo) || DEAL_STAGES.includes(a.stageFrom)));
}

/** Every enquiry that could be due was received by this date. */
function receivedBefore(nowMs, months) {
  return new Date(nowMs - months * SHORTEST_MONTH_MS);
}

/**
 * `keep`, `delete`, or `reduce` to the address alone for someone who asked for our
 * emails. Zeus keeps every enquiry that became a deal. An unreadable date keeps
 * the enquiry: `why: 'no-date'` is for a person to look at.
 */
function planEnquiryRetention({ enquiry, lead, activities, months, nowMs }) {
  if (enquiry.reducedAt) return { action: 'keep', why: 'address-only' };
  if (becameDeal(lead, activities)) return { action: 'keep', why: 'deal' };
  const last = lastContactMs(enquiry, activities, nowMs);
  if (Number.isNaN(last)) return { action: 'keep', why: 'no-date' };
  if (deleteAfterMs(last, months) > nowMs) return { action: 'keep', why: 'recent-contact' };
  return { action: enquiry.email && enquiry.brief?.marketingConsent?.given ? 'reduce' : 'delete' };
}

/** What stays for someone who asked for our emails: the address and the proof that they asked. */
function planReducedEnquiry(enquiry, { now }) {
  return {
    email: enquiry.email,
    company: enquiry.company,
    subsidiaryId: enquiry.subsidiaryId,
    marketingConsent: enquiry.brief.marketingConsent,
    receivedAt: enquiry.receivedAt,
    reducedAt: now,
  };
}

module.exports = {
  CONTACT_KINDS,
  RETENTION_CHOICES,
  enquiryRetentionMonths,
  lastContactMs,
  planEnquiryRetention,
  planReducedEnquiry,
  receivedBefore,
};
