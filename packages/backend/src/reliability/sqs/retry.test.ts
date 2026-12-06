import { describe, expect, it } from 'vitest';

import { AppError } from '../../common/errors/app-error.js';
import { MalformedMessageError, UnknownEventTypeError } from './envelope.js';
import { classifyFailure, NonRetryableError, visibilityDelaySeconds } from './retry.js';

describe('retry classification', () => {
  it('treats malformed envelopes and unknown event types as permanent', () => {
    expect(classifyFailure(new MalformedMessageError('INVALID_JSON', 'bad'))).toBe('permanent');
    expect(classifyFailure(new UnknownEventTypeError('quotes.unknown'))).toBe('permanent');
  });

  it('treats an explicit non-retryable error as permanent', () => {
    expect(classifyFailure(new NonRetryableError('unrecoverable'))).toBe('permanent');
  });

  it('treats business 4xx errors as permanent', () => {
    expect(classifyFailure(new AppError('INVALID_SCHEDULE', 'bad schedule', 400))).toBe('permanent');
    expect(classifyFailure(new AppError('FORBIDDEN', 'no', 403))).toBe('permanent');
    expect(classifyFailure(new AppError('STALE_VERSION', 'stale', 409))).toBe('permanent');
  });

  it('treats timeout, throttling and 5xx errors as transient', () => {
    expect(classifyFailure(new AppError('TIMEOUT', 'slow', 408))).toBe('transient');
    expect(classifyFailure(new AppError('THROTTLED', 'later', 429))).toBe('transient');
    expect(classifyFailure(new AppError('UPSTREAM', 'down', 503))).toBe('transient');
  });

  it('treats socket and provider throttling codes as transient', () => {
    expect(classifyFailure(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toBe('transient');
    expect(classifyFailure(Object.assign(new Error('slow'), { code: 'ETIMEDOUT' }))).toBe('transient');
    expect(classifyFailure(Object.assign(new Error('throttle'), { code: 'ThrottlingException' }))).toBe(
      'transient',
    );
  });

  it('defaults an unknown exception to transient rather than dropping work', () => {
    expect(classifyFailure(new Error('unexpected'))).toBe('transient');
    expect(classifyFailure('string failure')).toBe('transient');
  });

  it('grows the visibility delay with the receive count and caps it', () => {
    const first = visibilityDelaySeconds(1);
    const second = visibilityDelaySeconds(2);
    expect(first).toBe(10);
    expect(second).toBe(20);
    expect(visibilityDelaySeconds(50)).toBeLessThanOrEqual(300);
    expect(visibilityDelaySeconds(0)).toBe(10);
  });
});
