import { describe, expect, it } from 'vitest';
import { createIdempotencyKey, fingerprint, SubmissionGuard } from './idempotency.js';

function sequence(values: readonly number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length] ?? 0;
}

describe('createIdempotencyKey', () => {
  it('produces a 16-128 character lowercase hex key', () => {
    const key = createIdempotencyKey(sequence([0.1, 0.5, 0.9]));
    expect(key).toHaveLength(32);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('fingerprint', () => {
  it('is stable regardless of object key order', () => {
    expect(fingerprint({ b: 1, a: { d: 2, c: 3 } })).toBe(fingerprint({ a: { c: 3, d: 2 }, b: 1 }));
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
  });
});

describe('SubmissionGuard', () => {
  it('blocks a duplicate submit while a request is in flight', () => {
    const guard = new SubmissionGuard(() => 'a'.repeat(32));
    const first = guard.tryBegin('payload');
    expect(first.started).toBe(true);
    expect(guard.tryBegin('payload')).toEqual({ started: false, reason: 'in-flight' });
  });

  it('reuses the key for a retry of the same payload', () => {
    let created = 0;
    const guard = new SubmissionGuard(() => {
      created += 1;
      return `${created}`.padStart(32, '0');
    });
    const first = guard.tryBegin('payload');
    guard.retry();
    const second = guard.tryBegin('payload');
    expect(first.started && second.started && first.key === second.key).toBe(true);
    expect(created).toBe(1);
  });

  it('rotates the key when the payload changes', () => {
    let created = 0;
    const guard = new SubmissionGuard(() => {
      created += 1;
      return `${created}`.padStart(32, '0');
    });
    const first = guard.tryBegin('payload-a');
    guard.retry();
    const second = guard.tryBegin('payload-b');
    expect(first.started && second.started && first.key !== second.key).toBe(true);
    expect(created).toBe(2);
  });

  it('starts a fresh operation after success or reset', () => {
    let created = 0;
    const guard = new SubmissionGuard(() => {
      created += 1;
      return `${created}`.padStart(32, '0');
    });
    guard.tryBegin('payload');
    guard.succeed();
    guard.tryBegin('payload');
    expect(created).toBe(2);

    guard.reset();
    expect(guard.inFlight).toBe(false);
  });
});
