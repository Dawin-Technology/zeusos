/**
 * Firestore date coercion tests.
 *
 * The plain-map case is the one that mattered: 15 of 17 live employee
 * records store employmentDates.joiningDate as {seconds, nanoseconds}, and
 * the previous coercion turned that into an Invalid Date, which silently
 * disabled payroll proration.
 */
import { describe, it, expect } from 'vitest';
import { toDateOrNull } from '../firestoreDate';

const JAN_5_2026 = Date.UTC(2026, 0, 5) / 1000;

describe('toDateOrNull', () => {
  it('passes through a real Date', () => {
    const d = new Date('2026-01-05T00:00:00Z');
    expect(toDateOrNull(d)?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('parses an ISO string', () => {
    expect(toDateOrNull('2026-01-05T00:00:00Z')?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('parses epoch millis', () => {
    expect(toDateOrNull(JAN_5_2026 * 1000)?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('calls toDate() on a Firestore Timestamp', () => {
    const ts = { toDate: () => new Date('2026-01-05T00:00:00Z') };
    expect(toDateOrNull(ts)?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('handles a PLAIN {seconds, nanoseconds} map — the shape that broke proration', () => {
    // `new Date({seconds, nanoseconds})` is an Invalid Date, and every
    // comparison against Invalid Date is false, so the proration branches
    // were skipped and a mid-month joiner was paid a full month.
    const plain = { seconds: JAN_5_2026, nanoseconds: 0 };
    expect(toDateOrNull(plain)?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('falls back to seconds when toDate() throws', () => {
    const hostile = {
      toDate: () => {
        throw new Error('prototype stripped');
      },
      seconds: JAN_5_2026,
    };
    expect(toDateOrNull(hostile)?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('falls back to seconds when toDate() returns something unusable', () => {
    const odd = { toDate: () => new Date('nonsense'), seconds: JAN_5_2026 };
    expect(toDateOrNull(odd)?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('returns null — never an Invalid Date — for unparseable input', () => {
    // The contract that matters: null forces the caller to decide. An
    // Invalid Date pretends to be a date and fails every comparison quietly.
    for (const bad of [null, undefined, '', 'not a date', {}, { nanoseconds: 5 }]) {
      const out = toDateOrNull(bad as Parameters<typeof toDateOrNull>[0]);
      expect(out).toBeNull();
    }
  });

  it('rejects an Invalid Date instance rather than passing it through', () => {
    expect(toDateOrNull(new Date('nonsense'))).toBeNull();
  });
});
