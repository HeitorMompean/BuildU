import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '../catalog/http.js';
import { describeError } from './errors.js';

function apiError(status: number, code = 'ANY'): ApiRequestError {
  return new ApiRequestError(status, code, 'req-1', null, status === 0 || status >= 500);
}

describe('describeError', () => {
  it('treats a transport failure as offline and retryable', () => {
    const described = describeError(apiError(0, 'NETWORK_UNAVAILABLE'));
    expect(described.title).toContain('offline');
    expect(described.retryable).toBe(true);
    expect(described.message).toContain('Nothing was submitted');
  });

  it('asks for a new session on 401 without losing the draft', () => {
    const described = describeError(apiError(401));
    expect(described.title).toContain('session');
    expect(described.message).toContain('draft');
    expect(described.retryable).toBe(false);
  });

  it('flags a version conflict as a conflict and retryable reload', () => {
    const described = describeError(apiError(409, 'JOB_NOT_EDITABLE'));
    expect(described.conflict).toBe(true);
    expect(described.title).toContain('no longer be edited');
    expect(described.message).not.toContain('req-1');
  });

  it('maps an unknown 409 to a reload message', () => {
    const described = describeError(apiError(409));
    expect(described.conflict).toBe(true);
    expect(described.message).toContain('Reload');
  });

  it('does not expose server internals for 403 or 500', () => {
    const forbidden = describeError(apiError(403));
    expect(forbidden.title).toBe('Not allowed');
    expect(forbidden.retryable).toBe(false);
    const unavailable = describeError(apiError(503));
    expect(unavailable.title).toContain('unavailable');
    expect(unavailable.message).toContain('Nothing was submitted');
  });

  it('falls back for non-API errors', () => {
    expect(describeError(new Error('boom')).title).toBe('Something went wrong');
  });
});
