/**
 * Payee payment methods: client helpers, and lockstep with the callable's
 * policy (functions/src/hr-central/lib/payeeMethodPolicy.js) and plans.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canVerify,
  maskedCoordinates,
  METHOD_CHANNELS,
  METHOD_STATUSES,
  MIN_RETIRE_REASON,
  MOMO_NETWORKS,
  sortMethods,
  VERIFICATION_METHODS,
} from '../payeeMethods';
import { CONSULTANT_WHT_RATE_PERCENT, REMITTANCE_TAX_TYPES } from '../../services/payroll-finance.service';

const root = resolve(__dirname, '../../../../../..');
const policy = readFileSync(resolve(root, 'functions/src/hr-central/lib/payeeMethodPolicy.js'), 'utf8');
const plan = readFileSync(resolve(root, 'functions/src/hr-central/lib/payrollFinancePlan.js'), 'utf8');
const rules = readFileSync(resolve(root, 'firestore.rules'), 'utf8');

function listAfter(source: string, marker: string): string[] {
  const at = source.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  const open = source.indexOf('[', at);
  const close = source.indexOf(']', open);
  return [...source.slice(open, close).matchAll(/'([^']+)'/g)].map((m) => m[1]);
}
const numberAfter = (source: string, marker: string) => Number(source.slice(source.indexOf(marker) + marker.length).match(/\d+/)?.[0]);

describe('payee payment methods', () => {
  it('shows only the last four characters of a destination', () => {
    expect(maskedCoordinates({ channel: 'bank', bank: { bankName: 'Stanbic', accountNumber: '9030001234567' } })).toBe('Stanbic ••4567');
    expect(maskedCoordinates({ channel: 'mobile_money', momo: { msisdn: '256772123456', msisdnKey: '772123456', network: 'MTN' } })).toBe('MTN ••3456');
  });

  it('puts the default first, then verified, awaiting and retired', () => {
    const sorted = sortMethods([
      { status: 'retired', isDefault: false, label: 'A' },
      { status: 'pending', isDefault: false, label: 'B' },
      { status: 'verified', isDefault: false, label: 'D' },
      { status: 'verified', isDefault: true, label: 'Z' },
      { status: 'verified', isDefault: false, label: 'C' },
    ] as const);
    expect(sorted.map((m) => m.label)).toEqual(['Z', 'C', 'D', 'B', 'A']);
  });

  it('never offers Verify to whoever added or reopened the method', () => {
    expect(canVerify({ status: 'pending', addedBy: 'a' }, 'a')).toBe(false);
    expect(canVerify({ status: 'pending', addedBy: 'a' }, 'b')).toBe(true);
    expect(canVerify({ status: 'pending', addedBy: 'a', reopenedBy: 'b' }, 'b')).toBe(false);
    expect(canVerify({ status: 'verified', addedBy: 'a' }, 'b')).toBe(false);
    expect(canVerify({ status: 'pending', addedBy: 'a' }, null)).toBe(false);
  });
});

describe('payroll to finance lockstep', () => {
  it('the client vocabulary is the callable’s', () => {
    expect([...METHOD_CHANNELS]).toEqual(listAfter(policy, 'METHOD_CHANNELS ='));
    expect([...METHOD_STATUSES]).toEqual(listAfter(policy, 'METHOD_STATUSES ='));
    expect([...VERIFICATION_METHODS]).toEqual(listAfter(policy, 'VERIFICATION_METHODS ='));
    expect([...MOMO_NETWORKS]).toEqual(listAfter(policy, 'MOMO_NETWORKS ='));
    expect(MIN_RETIRE_REASON).toBe(numberAfter(policy, 'MIN_RETIRE_REASON ='));
    expect([...REMITTANCE_TAX_TYPES]).toEqual(listAfter(plan, 'REMITTANCE_TAX_TYPES ='));
    expect(CONSULTANT_WHT_RATE_PERCENT).toBe(numberAfter(plan, 'CONSULTANT_WHT_RATE_PERCENT ='));
  });

  it('the rules give no client a write to a payment method or a remittance', () => {
    for (const name of ['payeePaymentMethods', 'payrollRemittances']) {
      const at = rules.indexOf(`match /${name}/`);
      expect(at).toBeGreaterThan(-1);
      const block = rules.slice(at, rules.indexOf('}', rules.indexOf('{', rules.indexOf('{', at) + 1)) + 1);
      expect(block).toContain('allow read: if canRunPayroll();');
      expect(block).not.toMatch(/allow[^;]*(write|create|update|delete)/);
    }
  });
});
