import { AppError } from '../../common/errors/app-error.js';
import { retryDelayMs, type RetryPolicy } from '../backoff.js';

/**
 * Retry classification for consumed messages.
 *
 * `permanent` means the same bytes cannot succeed: malformed input, an unknown
 * event type, or a business rejection. The consumer never retries those in
 * process; it leaves the message for SQS, whose `maxReceiveCount` redrives it
 * to the DLQ, where an operator can inspect and correct it.
 *
 * `transient` means the failure may pass: a timeout, a connection reset, a
 * throttled dependency or an unexpected exception. The consumer extends the
 * visibility timeout and lets SQS deliver it again.
 */
export type FailureClass = 'transient' | 'permanent';

/** Mark a handler error as permanent without relying on an HTTP status. */
export class NonRetryableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'NonRetryableError';
  }
}

const TRANSIENT_APP_STATUSES: readonly number[] = [408, 425, 429];
const TRANSIENT_CODES: readonly string[] = [
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ThrottlingException',
  'Throttling',
  'TooManyRequestsException',
  'RequestTimeout',
  'RequestTimeoutException',
  'ServiceUnavailable',
  'InternalError',
];

function codeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

/** True for anything an operator should treat as a redelivery candidate. */
export function classifyFailure(error: unknown): FailureClass {
  if (error instanceof NonRetryableError) return 'permanent';
  if (error instanceof AppError) {
    // 5xx, timeouts and throttling are transient; other 4xx are not.
    if (error.status >= 500) return 'transient';
    if (TRANSIENT_APP_STATUSES.includes(error.status)) return 'transient';
    if (error.status >= 400) return 'permanent';
    return 'transient';
  }

  const code = codeOf(error);
  if (code && TRANSIENT_CODES.includes(code)) return 'transient';
  if (code === 'ValidationException' || code === 'InvalidParameterValue') return 'permanent';

  // An unknown exception is treated as transient: losing work is worse than
  // repeating an idempotent handler.
  return 'transient';
}

export const SQS_RETRY_POLICY: RetryPolicy = {
  baseDelayMs: 10_000,
  maxDelayMs: 5 * 60_000,
};

/** Seconds to hide a failed message before SQS delivers it again. */
export function visibilityDelaySeconds(
  receiveCount: number,
  policy: RetryPolicy = SQS_RETRY_POLICY,
): number {
  return Math.max(1, Math.ceil(retryDelayMs(receiveCount, policy) / 1000));
}
