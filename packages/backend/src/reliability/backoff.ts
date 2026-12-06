/**
 * Bounded exponential backoff for at-least-once retries.
 *
 * `attempts` is the number of attempts already made (>= 1). The first retry
 * waits `baseDelayMs`, then doubles, capped at `maxDelayMs`. Everything is
 * deterministic given the inputs so a fake clock can assert exact times.
 */
export interface RetryPolicy {
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  baseDelayMs: 1_000,
  maxDelayMs: 5 * 60_000,
};

export function retryDelayMs(attempts: number, policy: RetryPolicy = DEFAULT_RETRY_POLICY): number {
  if (!Number.isFinite(attempts) || attempts < 1) return policy.baseDelayMs;
  const exponent = Math.min(Math.floor(attempts) - 1, 30);
  return Math.min(policy.baseDelayMs * 2 ** exponent, policy.maxDelayMs);
}
