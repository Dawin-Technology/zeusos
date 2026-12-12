/**
 * Payee payment methods: the policy (pure).
 *
 * `payeePaymentMethods/{methodId}` is one registered destination, a bank
 * account or a mobile-money wallet, that a staff member may be paid to. It is
 * added by one person, verified by a different one, and retired with a
 * reason; it is never deleted. Payroll's hand-off to finance pays to the
 * person's default verified method.
 *
 * This file decides; `payroll-finance.js` reads and writes. The client
 * mirror (labels and vocabulary only) is
 * src/modules/hr-central/payroll/utils/payeeMethods.ts, lockstep-tested.
 */

'use strict';

const crypto = require('crypto');

const METHOD_CHANNELS = Object.freeze(['bank', 'mobile_money']);
const METHOD_STATUSES = Object.freeze(['pending', 'verified', 'retired']);
const VERIFICATION_METHODS = Object.freeze(['document', 'callback']);
const MOMO_NETWORKS = Object.freeze(['MTN', 'Airtel']);
const MIN_RETIRE_REASON = 5;

class MethodRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const refuse = (code, message) => { throw new MethodRefusal(code, message); };

const clean = (v) => String(v == null ? '' : v).trim();
const digitsOf = (v) => clean(v).replace(/\D+/g, '');

/** 'mtn' / 'MTN Uganda' / 'airtel' → the network name used everywhere. */
function normalizeNetwork(provider) {
  const p = clean(provider).toLowerCase();
  if (p.startsWith('mtn')) return 'MTN';
  if (p.startsWith('airtel')) return 'Airtel';
  return '';
}

/** Last nine digits: the same wallet however the number was typed. */
function msisdnKey(raw) {
  const d = digitsOf(raw);
  return d.length >= 9 ? d.slice(-9) : null;
}

/** Validate and normalise what a person typed for a new method. */
function normalizeMethodInput(input) {
  const i = input || {};
  const employeeId = clean(i.employeeId);
  if (!employeeId || employeeId.includes('/')) refuse('invalid', 'Choose the staff member this method belongs to.');
  if (!METHOD_CHANNELS.includes(i.channel)) refuse('invalid', 'Choose bank or mobile money.');

  if (i.channel === 'bank') {
    const b = i.bank || {};
    const bankName = clean(b.bankName);
    const accountNumber = clean(b.accountNumber).replace(/\s+/g, '');
    if (!bankName) refuse('invalid', 'Enter the bank name.');
    if (accountNumber.length < 5) refuse('invalid', 'Enter the account number.');
    return {
      employeeId,
      channel: 'bank',
      bank: {
        bankName,
        bankCode: clean(b.bankCode) || null,
        accountNumber,
        accountName: clean(b.accountName) || null,
      },
      label: clean(i.label) || `${bankName} ••${accountNumber.slice(-4)}`,
    };
  }

  const m = i.momo || {};
  const msisdn = digitsOf(m.msisdn);
  const key = msisdnKey(msisdn);
  const network = normalizeNetwork(m.network);
  if (!key) refuse('invalid', 'Enter the mobile-money number.');
  if (!network) refuse('invalid', 'Choose MTN or Airtel.');
  return {
    employeeId,
    channel: 'mobile_money',
    momo: { msisdn, msisdnKey: key, network, registeredName: clean(m.registeredName) || null },
    label: clean(i.label) || `${network} ••${key.slice(-4)}`,
  };
}

/** What makes two methods the same destination. */
function coordinateKey(method) {
  if (method.channel === 'bank') {
    return `bank:${clean(method.bank.bankName).toLowerCase()}:${clean(method.bank.accountNumber)}`;
  }
  return `momo:${method.momo.msisdnKey}`;
}

/**
 * One document per person per destination: adding it twice finds the first.
 * The id is a digest, so an account or wallet number never appears in an id,
 * a link or an event.
 */
function methodDocId(method) {
  const digest = crypto.createHash('sha256').update(coordinateKey(method)).digest('hex').slice(0, 20);
  return `${method.employeeId}__${digest}`;
}

/** The destination block a payable carries, rebuilt from a method. */
function destinationFromMethod(method) {
  if (!method) return {};
  if (method.channel === 'bank' && method.bank) {
    return {
      bankName: method.bank.bankName,
      bankCode: method.bank.bankCode || null,
      accountNumber: method.bank.accountNumber,
      accountName: method.bank.accountName || null,
    };
  }
  if (method.channel === 'mobile_money' && method.momo) {
    return {
      momoNumber: method.momo.msisdn,
      momoNetwork: method.momo.network,
      registeredName: method.momo.registeredName || null,
    };
  }
  return {};
}

/**
 * Adding: a new method is born pending; adding a retired one again reopens
 * it as pending (it must be verified afresh); adding a live one is refused.
 */
function planAdd(existing, method, ctx) {
  if (existing && existing.status !== 'retired') {
    refuse('wrong_state', 'That payment method is already on this person’s record.');
  }
  const base = {
    ...method,
    status: 'pending',
    isDefault: false,
    updatedAt: ctx.now,
  };
  if (existing) {
    return { outcome: 'reopened', doc: { ...base, reopenedBy: ctx.uid, reopenedAt: ctx.now } };
  }
  return {
    outcome: 'created',
    doc: { ...base, payeeName: ctx.payeeName || null, addedBy: ctx.uid, addedByName: ctx.name || null, addedAt: ctx.now },
  };
}

/** Verifying: a different person from the one who added (or reopened) it. */
function planVerify(method, input, ctx) {
  if (!method) refuse('not_found', 'That payment method was not found.');
  if (method.status !== 'pending') refuse('wrong_state', 'Only a method awaiting verification can be verified.');
  const maker = method.reopenedBy || method.addedBy;
  if (maker && maker === ctx.uid) refuse('wrong_state', 'A payment method is verified by someone other than the person who added it.');
  const how = clean(input && input.method);
  if (!VERIFICATION_METHODS.includes(how)) refuse('invalid', 'Say how the method was checked.');
  const evidence = clean(input && input.evidence);
  if (evidence.length < 5) refuse('invalid', 'Note what was checked (the letter seen, or who confirmed by call).');
  return {
    updates: {
      status: 'verified',
      verifiedBy: ctx.uid,
      verifiedByName: ctx.name || null,
      verifiedAt: ctx.now,
      verification: { method: how, evidence },
      updatedAt: ctx.now,
    },
    makeDefault: input.makeDefault === true,
  };
}

function planRetire(method, input, ctx) {
  if (!method) refuse('not_found', 'That payment method was not found.');
  if (method.status === 'retired') refuse('wrong_state', 'That payment method is already retired.');
  const reason = clean(input && input.reason);
  if (reason.length < MIN_RETIRE_REASON) refuse('invalid', 'Give a reason for retiring this method.');
  return {
    updates: {
      status: 'retired',
      isDefault: false,
      retiredBy: ctx.uid,
      retiredAt: ctx.now,
      retiredReason: reason,
      updatedAt: ctx.now,
    },
  };
}

function planSetDefault(method) {
  if (!method) refuse('not_found', 'That payment method was not found.');
  if (method.status !== 'verified') refuse('wrong_state', 'Only a verified method can be the default.');
  return { employeeId: method.employeeId };
}

module.exports = {
  METHOD_CHANNELS,
  METHOD_STATUSES,
  VERIFICATION_METHODS,
  MOMO_NETWORKS,
  MIN_RETIRE_REASON,
  MethodRefusal,
  normalizeNetwork,
  msisdnKey,
  normalizeMethodInput,
  coordinateKey,
  methodDocId,
  destinationFromMethod,
  planAdd,
  planVerify,
  planRetire,
  planSetDefault,
};
