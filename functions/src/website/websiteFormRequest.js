/**
 * What the website's public form endpoints share: reading a multipart post with
 * no extra dependency, and the per-address limit. A limiter that cannot read its
 * record lets the post through, because a real enquiry matters more than a bot.
 */

'use strict';

const admin = require('firebase-admin');
const { logger } = require('firebase-functions');
const plan = require('./lib/websiteFormPlan');

const RATE_COLLECTION = 'website_form_rate_limits';

/** Text fields and files of a posted form. Throws on a body that is not one. */
async function readForm(req) {
  const data = await new Response(req.rawBody, { headers: { 'content-type': req.headers['content-type'] || '' } }).formData();
  const fields = {};
  const files = {};
  for (const [name, value] of data.entries()) {
    if (typeof value === 'string') fields[name] = value;
    else files[name] = value;
  }
  return { fields, files };
}

/** Cloud Run appends the address it saw to whatever the client claimed, so only the last counts. */
function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',');
  return forwarded[forwarded.length - 1].trim() || req.ip || '';
}

async function withinRateLimit(req, form) {
  const ref = admin.firestore().collection(RATE_COLLECTION).doc(plan.rateKey(form, clientIp(req)));
  try {
    return await admin.firestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const out = plan.planRateLimit({ form, stored: snap.data(), nowMs: Date.now() });
      tx.set(ref, out.patch);
      return out.allowed;
    });
  } catch (err) {
    logger.warn('[websiteForms] rate limit unavailable', { form, error: err.message });
    return true;
  }
}

/** The handling every form endpoint starts with. Returns false once it has answered. */
function acceptPost(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return false;
  }
  const origin = req.headers.origin;
  if (origin && !plan.WEBSITE_ORIGINS.includes(origin)) {
    res.status(403).json({ error: 'origin not allowed' });
    return false;
  }
  return true;
}

module.exports = { RATE_COLLECTION, acceptPost, clientIp, readForm, withinRateLimit };
