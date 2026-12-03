/**
 * Explicit, exception-free domain results.
 *
 * Domain functions never throw for expected rule violations: they return a
 * `Result` with a stable `DomainErrorCode` so callers (API, worker, tests) can
 * map failures deterministically. Programming errors (bad types) are left to
 * TypeScript; runtime provider failures do not belong in this package.
 */

export const DOMAIN_ERROR_CODES = [
  'INVALID_ID',
  'INVALID_MONEY',
  'INVALID_CURRENCY',
  'MONEY_OVERFLOW',
  'CURRENCY_MISMATCH',
  'INVALID_INSTANT',
  'INVALID_SCHEDULE',
  'INVALID_TRANSITION',
  'TERMINAL_STATE',
  'STALE_VERSION',
  'FORBIDDEN_ACTOR',
  'NOT_A_PARTICIPANT',
  'QUOTE_EXPIRED',
  'QUOTE_NOT_EXPIRED',
  'QUOTE_NOT_SUBMITTED',
  'JOB_NOT_ACCEPTING_QUOTES',
  'JOB_ALREADY_BOOKED',
  'ASSIGNMENT_MISMATCH',
  'PAYMENT_CONFIRMATION_REQUIRED',
  'BOOKING_NOT_COMPLETED',
  'REVIEW_NOT_ELIGIBLE',
  'REVIEW_ALREADY_EXISTS',
  'REVIEW_ROLE_MISMATCH',
  'DISPUTE_POLICY_NOT_APPROVED',
  'DISPUTE_ALREADY_OPEN',
  'INVALID_DISPUTE_STATE',
  'INVALID_PERMISSION',
  'INVALID_WORKER_STATE',
  'INVALID_RANKING_INPUT',
] as const;

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

export interface DomainError {
  readonly code: DomainErrorCode;
  readonly message: string;
  /** Safe, non-personal context (ids, states, versions) for tests and logs. */
  readonly details?: Readonly<Record<string, string | number | boolean>>;
}

export type Result<T, E = DomainError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function domainError(
  code: DomainErrorCode,
  message: string,
  details?: Readonly<Record<string, string | number | boolean>>,
): DomainError {
  return details === undefined ? { code, message } : { code, message, details };
}

/** Convenience for the dominant case: a domain failure with an error code. */
export function fail(
  code: DomainErrorCode,
  message: string,
  details?: Readonly<Record<string, string | number | boolean>>,
): Result<never, DomainError> {
  return err(domainError(code, message, details));
}

export function isOk<T, E>(result: Result<T, E>): result is { readonly ok: true; readonly value: T } {
  return result.ok;
}

export function isErr<T, E>(result: Result<T, E>): result is { readonly ok: false; readonly error: E } {
  return !result.ok;
}

export function mapResult<T, U, E>(result: Result<T, E>, map: (value: T) => U): Result<U, E> {
  return result.ok ? ok(map(result.value)) : result;
}

export function flatMapResult<T, U, E>(
  result: Result<T, E>,
  next: (value: T) => Result<U, E>,
): Result<U, E> {
  return result.ok ? next(result.value) : result;
}

export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback;
}
