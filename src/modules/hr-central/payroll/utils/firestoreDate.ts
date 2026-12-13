/**
 * Tolerant Firestore date coercion.
 *
 * The same logical field arrives in several shapes depending on how the
 * document was written and which SDK read it back:
 *
 *   - a real `Date`
 *   - a Firestore `Timestamp` (has `.toDate()`)
 *   - a PLAIN `{ seconds, nanoseconds }` map, when the value was written as
 *     an object literal rather than a Timestamp, or round-tripped through
 *     JSON (seeding, imports, some server paths)
 *   - an ISO string or epoch millis
 *
 * The plain-map case is not hypothetical: 15 of 17 live employee records
 * store `employmentDates.joiningDate` that way. The previous inline
 * coercion — `ts.toDate?.() || new Date(ts)` — looks like it handles it,
 * but `new Date({seconds, nanoseconds})` produces an **Invalid Date**, and
 * every comparison against an Invalid Date is false. So proration silently
 * did nothing: a mid-month joiner was paid a full month, with `isProrated:
 * false` recorded on the payslip as if that were a considered answer.
 *
 * Returning null rather than an Invalid Date is the point. Null forces the
 * caller to handle "no usable date"; an Invalid Date pretends to be one and
 * fails every test quietly.
 */

/** Anything Firestore might hand back for a timestamp-ish field. */
type DateLike =
  | Date
  | string
  | number
  | { toDate?: () => Date; seconds?: number; nanoseconds?: number }
  | null
  | undefined;

/**
 * Coerce a Firestore date-ish value to a Date, or null if it cannot be
 * parsed. Never returns an Invalid Date.
 */
export function toDateOrNull(value: DateLike): Date | null {
  if (value === null || value === undefined) return null;

  let date: Date | undefined;

  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'string' || typeof value === 'number') {
    date = new Date(value);
  } else if (typeof value === 'object') {
    const v = value as { toDate?: () => Date; seconds?: number };

    if (typeof v.toDate === 'function') {
      // A Timestamp read through a path that stripped its prototype can
      // still expose toDate but throw on call — fall through if so.
      try {
        date = v.toDate();
      } catch {
        /* fall through to the seconds fallback */
      }
    }

    if ((!date || isNaN(date.getTime())) && typeof v.seconds === 'number') {
      date = new Date(v.seconds * 1000);
    }
  }

  if (!date || isNaN(date.getTime())) return null;
  return date;
}
