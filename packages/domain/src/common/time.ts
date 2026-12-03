import { fail, type Result, ok } from './result.js';

/**
 * Time is always an explicit UTC instant injected by the caller.
 *
 * Domain rules never read the wall clock: expiry, scheduling, and transition
 * ordering take an `Instant` so behaviour is deterministic and testable.
 * `systemClock` is the composition-boundary adapter, not a domain dependency.
 */
export type Instant = string & { readonly __brand: 'Instant' };

const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

export function parseInstant(value: unknown): Result<Instant> {
  if (typeof value !== 'string' || !INSTANT_PATTERN.test(value)) {
    return fail('INVALID_INSTANT', 'instant must be an ISO 8601 UTC timestamp ending in Z', {
      value: typeof value === 'string' ? value.slice(0, 40) : typeof value,
    });
  }
  const millis = Date.parse(value);
  if (!Number.isFinite(millis)) {
    return fail('INVALID_INSTANT', 'instant is not a real calendar time', { value: value.slice(0, 40) });
  }
  return ok(new Date(millis).toISOString() as Instant);
}

/** Cast for values produced by `parseInstant` or trusted infrastructure. */
export function unsafeInstant(value: string): Instant {
  return value as Instant;
}

export interface Clock {
  now(): Instant;
}

export function fixedClock(instant: Instant): Clock {
  return { now: () => instant };
}

export function systemClock(): Clock {
  return { now: () => new Date().toISOString() as Instant };
}

export function instantToMillis(instant: Instant): number {
  return Date.parse(instant);
}

/** Returns -1, 0, or 1 for earlier, equal, or later. */
export function compareInstants(left: Instant, right: Instant): -1 | 0 | 1 {
  const a = instantToMillis(left);
  const b = instantToMillis(right);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function isBefore(left: Instant, right: Instant): boolean {
  return compareInstants(left, right) < 0;
}

export function isAtOrAfter(left: Instant, right: Instant): boolean {
  return compareInstants(left, right) >= 0;
}

/** Expiry is inclusive at the boundary: at `expiresAt` the quote is expired. */
export function isExpired(at: Instant, expiresAt: Instant): boolean {
  return compareInstants(at, expiresAt) >= 0;
}

/** Adds a whole number of minutes; negative values move backwards. */
export function addMinutes(instant: Instant, minutes: number): Result<Instant> {
  if (!Number.isSafeInteger(minutes)) {
    return fail('INVALID_INSTANT', 'minutes must be a safe integer');
  }
  return fromMillis(instantToMillis(instant) + minutes * 60_000);
}

export function addMilliseconds(instant: Instant, milliseconds: number): Result<Instant> {
  if (!Number.isSafeInteger(milliseconds)) {
    return fail('INVALID_INSTANT', 'milliseconds must be a safe integer');
  }
  return fromMillis(instantToMillis(instant) + milliseconds);
}

function fromMillis(millis: number): Result<Instant> {
  if (!Number.isFinite(millis) || Math.abs(millis) > 8.64e15) {
    return fail('INVALID_INSTANT', 'computed instant is outside the supported date range');
  }
  return ok(new Date(millis).toISOString() as Instant);
}

/** True only when `start` is strictly earlier than `end`. */
export function isValidWindow(start: Instant, end: Instant): boolean {
  return isBefore(start, end);
}
