import { describe, expect, it } from 'vitest';

import { retryDelayMs, type RetryPolicy } from './backoff.js';

const policy: RetryPolicy = { baseDelayMs: 1_000, maxDelayMs: 10_000 };

describe('retryDelayMs', () => {
  it('doubles from the first retry and stops at the cap', () => {
    expect([1, 2, 3, 4, 5, 6].map((attempts) => retryDelayMs(attempts, policy))).toEqual([
      1_000, 2_000, 4_000, 8_000, 10_000, 10_000,
    ]);
  });

  it('treats missing or nonsensical attempt counts as the first retry', () => {
    expect(retryDelayMs(0, policy)).toBe(1_000);
    expect(retryDelayMs(-3, policy)).toBe(1_000);
    expect(retryDelayMs(Number.NaN, policy)).toBe(1_000);
  });

  it('never overflows for a very large attempt count', () => {
    expect(retryDelayMs(10_000, policy)).toBe(10_000);
  });
});
