import { describe, expect, it } from 'vitest';

import {
  AdminApiError,
  buildQuery,
  errorCode,
  requestJson,
} from '../src/features/users/shared/transport.js';
import { API, jsonResponse, spyFetch } from './support.js';

async function failure(run: () => Promise<unknown>): Promise<AdminApiError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof AdminApiError) return error;
    throw error;
  }
  throw new Error('expected an AdminApiError');
}

describe('admin transport guards', () => {
  it('refuses any path outside the three admin resources before fetching', async () => {
    const spy = spyFetch(() => jsonResponse(200, {}));
    const error = await failure(() =>
      requestJson({ ...API, fetchImpl: spy.fetchImpl, path: '/v1/me' }),
    );
    expect(error.code).toBe('REQUEST_PATH_REJECTED');
    expect(spy.calls).toHaveLength(0);
  });

  it('refuses traversal and nested escape attempts', async () => {
    const spy = spyFetch(() => jsonResponse(200, {}));
    for (const path of ['/v1/admin/users/../../me', '/v1/admin/../me', '/v1/admin/payments']) {
      const error = await failure(() => requestJson({ ...API, fetchImpl: spy.fetchImpl, path }));
      expect(error.code).toBe('REQUEST_PATH_REJECTED');
    }
    expect(spy.calls).toHaveLength(0);
  });

  it('reports a missing API configuration instead of calling fetch', async () => {
    const spy = spyFetch(() => jsonResponse(200, {}));
    const error = await failure(() =>
      requestJson({
        baseUrl: undefined,
        token: 't',
        fetchImpl: spy.fetchImpl,
        path: '/v1/admin/users',
      }),
    );
    expect(error.code).toBe('API_NOT_CONFIGURED');
    expect(spy.calls).toHaveLength(0);
  });

  it('serialises only defined, non-empty query values', () => {
    expect(buildQuery({ status: 'active', query: '', cursor: undefined, limit: 20 })).toBe(
      '?status=active&limit=20',
    );
    expect(buildQuery({ query: 'a b&c' })).toBe('?query=a+b%26c');
    expect(buildQuery({})).toBe('');
  });
});

describe('admin transport requests', () => {
  it('sends the session token server-side and never caches', async () => {
    const spy = spyFetch(() => jsonResponse(200, { items: [], nextCursor: null }));
    const page = await requestJson<{ items: unknown[]; nextCursor: null }>({
      ...API,
      fetchImpl: spy.fetchImpl,
      path: '/v1/admin/users',
      params: { status: 'active' },
    });

    expect(page.nextCursor).toBeNull();
    expect(spy.calls[0]?.url).toBe('https://api.example.com/v1/admin/users?status=active');
    expect(spy.calls[0]?.headers.get('authorization')).toBe('Bearer admin-token');
    expect(spy.calls[0]?.headers.get('accept')).toBe('application/json');
    expect(spy.calls[0]?.body).toBeNull();
  });

  it('posts a JSON body only for mutations', async () => {
    const spy = spyFetch(() => jsonResponse(200, { id: 'x' }));
    await requestJson({
      ...API,
      fetchImpl: spy.fetchImpl,
      path: '/v1/admin/workers/abc/verification',
      method: 'POST',
      body: { decision: 'verify', reason: 'documents checked', version: 2 },
    });

    expect(spy.calls[0]?.method).toBe('POST');
    expect(spy.calls[0]?.headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(spy.calls[0]?.body ?? '{}')).toEqual({
      decision: 'verify',
      reason: 'documents checked',
      version: 2,
    });
  });
});

describe('admin transport error mapping', () => {
  it('keeps a safe upstream code and drops the upstream message', async () => {
    const spy = spyFetch(() =>
      jsonResponse(403, { code: 'USERS_FORBIDDEN', message: 'internal detail: policy v7' }),
    );
    const error = await failure(() =>
      requestJson({ ...API, fetchImpl: spy.fetchImpl, path: '/v1/admin/users' }),
    );
    expect(error.code).toBe('USERS_FORBIDDEN');
    expect(error.status).toBe(403);
    expect(error.message).not.toContain('policy');
  });

  it('falls back to a status code when the upstream code is unsafe or missing', async () => {
    const spy = spyFetch(() => jsonResponse(409, { message: 'version 7 expected' }));
    const conflict = await failure(() =>
      requestJson({ ...API, fetchImpl: spy.fetchImpl, path: '/v1/admin/users/abc' }),
    );
    expect(conflict.code).toBe('VERSION_CONFLICT');

    const unsafe = spyFetch(() => jsonResponse(400, { code: 'not a code' }));
    const invalid = await failure(() =>
      requestJson({ ...API, fetchImpl: unsafe.fetchImpl, path: '/v1/admin/users' }),
    );
    expect(invalid.code).toBe('INVALID_REQUEST');
  });

  it('maps HTML/network/timeout/invalid-JSON failures without leaking bodies', async () => {
    const html = spyFetch(() => new Response('<html>stack trace</html>', { status: 500 }));
    expect((await failure(() => requestJson({ ...API, fetchImpl: html.fetchImpl, path: '/v1/admin/jobs' }))).code).toBe(
      'UPSTREAM_UNAVAILABLE',
    );

    const network = (async () => {
      throw new TypeError('fetch failed to connect to 10.0.0.1');
    }) as typeof fetch;
    expect((await failure(() => requestJson({ ...API, fetchImpl: network, path: '/v1/admin/jobs' }))).code).toBe(
      'UPSTREAM_UNAVAILABLE',
    );

    const timeout = (async () => {
      const error = new Error('timed out');
      error.name = 'TimeoutError';
      throw error;
    }) as typeof fetch;
    expect((await failure(() => requestJson({ ...API, fetchImpl: timeout, path: '/v1/admin/jobs' }))).code).toBe(
      'UPSTREAM_TIMEOUT',
    );

    const broken = spyFetch(() => new Response('not json', { status: 200 }));
    expect((await failure(() => requestJson({ ...API, fetchImpl: broken.fetchImpl, path: '/v1/admin/jobs' }))).code).toBe(
      'UPSTREAM_INVALID',
    );
  });

  it('reduces an unexpected throwable to a stable code', () => {
    expect(errorCode(new Error('boom'))).toBe('UNEXPECTED_ERROR');
    expect(errorCode(new AdminApiError('NOT_FOUND', 404))).toBe('NOT_FOUND');
  });
});
