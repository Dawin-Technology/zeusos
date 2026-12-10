/**
 * What a job application from the public website must be, and how long it is
 * kept. Pure: ../websiteApplication.js does the reads and writes. A CV is judged by its bytes, never by the name or type the browser sent.
 */

'use strict';

const { EMAIL, clean, oneLine } = require('./websiteFormPlan');

const MAX_CV_BYTES = 5 * 1024 * 1024;
/** The CV plus the form's text, as multipart. A larger post is refused before it is parsed. */
const MAX_POST_BYTES = MAX_CV_BYTES + 256 * 1024;
const DEFAULT_RETENTION_MONTHS = 6;
const RETENTION_CHOICES = Object.freeze([3, 6, 12, 24]);
const COUNTER_ID = 'job_applications';
const CV_LINK_TTL_MS = 5 * 60 * 1000;

const ascii = (bytes, start, end) => Buffer.from(bytes.subarray(start, end)).toString('latin1');

/** The kind of file these bytes are, or null when it is not one we accept. */
function sniffCv(bytes) {
  if (ascii(bytes, 0, 5) === '%PDF-') return { ext: 'pdf', contentType: 'application/pdf' };
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return { ext: 'doc', contentType: 'application/msword' };
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    // A .docx is a zip, and so is everything else that is a zip: look for its main part.
    if (!Buffer.from(bytes).includes('word/')) return null;
    return { ext: 'docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', contentType: 'image/jpeg' };
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return { ext: 'png', contentType: 'image/png' };
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return { ext: 'webp', contentType: 'image/webp' };
  if (ascii(bytes, 4, 8) === 'ftyp' && /^(heic|heix|mif1|msf1)$/.test(ascii(bytes, 8, 12))) return { ext: 'heic', contentType: 'image/heic' };
  return null;
}

function checkCv(bytes) {
  if (!bytes || bytes.length === 0) return { error: 'a CV is required' };
  if (bytes.length > MAX_CV_BYTES) return { error: 'the CV is over 5 MB' };
  const kind = sniffCv(bytes);
  return kind ? { kind } : { error: 'the CV must be a PDF, Word document or photo' };
}

function parseApplication(fields) {
  if (clean(fields.website, 500)) return { ignored: true };
  const name = oneLine(clean(fields.name, 200));
  const email = clean(fields.email, 254).toLowerCase();
  const roleSlug = clean(fields.role, 120);
  const note = clean(fields.note, 2000);
  const link = clean(fields.link, 500);
  if (!name) return { error: 'name is required' };
  if (!EMAIL.test(email)) return { error: 'a full email address is required' };
  if (!/^[a-z0-9-]+$/.test(roleSlug)) return { error: 'the role is missing' };
  if (!note) return { error: 'a note is required' };
  if (!clean(fields.consent, 10)) return { error: 'consent is required' };
  if (link && !/^https?:\/\//i.test(link)) return { error: 'the link must start with https://' };
  return {
    application: {
      name,
      email,
      roleSlug,
      roleTitle: oneLine(clean(fields.roleTitle, 200)) || roleSlug,
      phone: oneLine(clean(fields.phone, 40)),
      location: oneLine(clean(fields.location, 200)),
      years: oneLine(clean(fields.years, 40)),
      link,
      note,
      heardFrom: oneLine(clean(fields.heardFrom, 60)),
    },
  };
}

/** A setting that is missing or not one of the choices is the period the form has always promised. */
function retentionMonths(settings) {
  const months = settings?.applicationRetentionMonths;
  return RETENTION_CHOICES.includes(months) ? months : DEFAULT_RETENTION_MONTHS;
}

/** The date this application goes, fixed when it arrives: it is what the applicant agreed to. */
function deleteAfterMs(nowMs, months) {
  const date = new Date(nowMs);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.getTime();
}

function referenceFor(number) {
  return `ZG-${String(number).padStart(4, '0')}`;
}

/** Tells HR where to look. Nothing about the applicant beyond a name, and never the CV. */
function applicationNotice(application, { reference }) {
  return {
    type: 'website_application',
    title: `${reference}: application for ${application.roleTitle}`,
    message: `${application.name} applied for ${application.roleTitle}.`,
    module: 'hr',
    actionUrl: '/hr/applications',
    priority: 'medium',
  };
}

module.exports = {
  COUNTER_ID,
  CV_LINK_TTL_MS,
  DEFAULT_RETENTION_MONTHS,
  MAX_CV_BYTES,
  MAX_POST_BYTES,
  RETENTION_CHOICES,
  applicationNotice,
  checkCv,
  deleteAfterMs,
  parseApplication,
  referenceFor,
  retentionMonths,
  sniffCv,
};
