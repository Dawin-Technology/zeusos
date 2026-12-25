/**
 * Pay off the readable employee record: the pure helpers and the one-off move.
 *   cd functions && node --test __tests__/hr-central/employeePay.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pay = require('../../src/hr-central/lib/employeePay');

const LEGACY = { basicSalary: 2000000, housingAllowance: 300000, transportAllowance: 100000, grossSalary: 2400000, currency: 'UGX', bankName: 'Stanbic' };

test('gross is always basic plus every allowance, whatever was stored', () => {
  const p = pay.normalisePay({ basicSalary: '1000', lunchAllowance: 50, grossSalary: 9, currency: 'ugx' });
  assert.equal(p.grossSalary, 1050);
  assert.equal(p.currency, 'UGX');
  assert.equal(pay.normalisePay({ basicSalary: -5 }).basicSalary, 0);
});

test('the pay record wins over the legacy fields; without one the legacy fields are read', () => {
  assert.equal(pay.payOf({ basicSalary: 3000000 }, { customFields: LEGACY }).basicSalary, 3000000);
  assert.equal(pay.payOf(null, { customFields: LEGACY }).grossSalary, 2400000);
  assert.equal(pay.payOf(null, {}).basicSalary, 0);
});

test('only pay keys are stripped from customFields', () => {
  assert.deepEqual(pay.legacyPayPaths({ customFields: LEGACY }), [
    'customFields.basicSalary', 'customFields.housingAllowance', 'customFields.transportAllowance',
    'customFields.grossSalary', 'customFields.currency',
  ]);
});

test('the one-off move copies once, never overwrites, and always strips', () => {
  const employee = { customFields: LEGACY };
  const copy = pay.planEmployeePayMove(employee, null);
  assert.equal(copy.action, 'copy');
  assert.equal(copy.pay.basicSalary, 2000000);
  assert.equal(copy.strip.length, 5);
  const strip = pay.planEmployeePayMove(employee, { basicSalary: 9 });
  assert.equal(strip.action, 'strip');
  assert.equal(strip.pay, undefined, 'an existing pay record is never overwritten');
  assert.equal(pay.planEmployeePayMove({ customFields: { bankName: 'x' } }, { basicSalary: 9 }).action, 'ok');
  assert.equal(pay.planEmployeePayMove({}, null).action, 'skip');
});

test('the client mirror names the same collection and pay keys', () => {
  const ts = fs.readFileSync(path.join(__dirname, '../../../src/modules/hr-central/services/employeePay.ts'), 'utf8');
  assert.match(ts, new RegExp(`EMPLOYEE_PAY_COLLECTION = '${pay.EMPLOYEE_PAY_COLLECTION}'`));
  const keys = ts.match(/PAY_FIELDS = \[([^\]]*)\]/);
  assert.ok(keys, 'PAY_FIELDS is declared in the client mirror');
  const listed = keys[1].match(/'([^']+)'/g).map((k) => k.slice(1, -1));
  assert.deepEqual(listed, pay.PAY_FIELDS);
});

test('the rules keep pay off the employee record and give it its own block', () => {
  const rules = fs.readFileSync(path.join(__dirname, '../../../firestore.rules'), 'utf8');
  assert.match(rules, /match \/employee_pay\/\{employeeId\}/);
  for (const key of pay.PAY_FIELDS) assert.ok(rules.includes(`'${key}'`), `rules name ${key}`);
});
