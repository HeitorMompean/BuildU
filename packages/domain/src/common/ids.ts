import { fail, type Result, ok } from './result.js';

/**
 * Branded identifiers.
 *
 * Every aggregate id is a UUID string at the boundary and a distinct branded
 * type inside the domain, so a job id cannot be passed where a booking id is
 * expected. Branding is erased at runtime.
 */
export type Brand<T, B extends string> = T & { readonly __brand: B };

export type Uuid = Brand<string, 'Uuid'>;
export type UserId = Brand<Uuid, 'UserId'>;
export type WorkerId = Brand<Uuid, 'WorkerId'>;
export type JobId = Brand<Uuid, 'JobId'>;
export type QuoteId = Brand<Uuid, 'QuoteId'>;
export type BookingId = Brand<Uuid, 'BookingId'>;
export type ReviewId = Brand<Uuid, 'ReviewId'>;
export type DisputeId = Brand<Uuid, 'DisputeId'>;
export type MediaId = Brand<Uuid, 'MediaId'>;
export type PaymentId = Brand<Uuid, 'PaymentId'>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** RFC 4122 version 1-8 UUIDs only; arbitrary hex is not accepted. */
export function isUuid(value: unknown): value is Uuid {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function parseUuid(value: unknown): Result<Uuid> {
  if (!isUuid(value)) {
    return fail('INVALID_ID', 'value is not a valid UUID', {
      value: typeof value === 'string' ? value.slice(0, 64) : typeof value,
    });
  }
  return ok(value);
}

/**
 * Cast for fixtures, seeds, and ids that were just parsed/validated upstream.
 * Never use it on untrusted input; use `parseUuid` there.
 */
export function unsafeId<T extends Uuid = Uuid>(value: string): T {
  return value as unknown as T;
}
