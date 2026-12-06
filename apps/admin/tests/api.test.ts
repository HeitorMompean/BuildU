import { describe, expect, it } from 'vitest';
import type { AdminSession } from '../src/server/auth.js';
import { BffError, bffDestination, forwardBff, isAllowedBffRequest } from '../src/server/api.js';

const session: AdminSession = {
  sub: 'sub',
  email: null,
  name: null,
  groups: ['admin'],
  issuer: 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ADMIN',
  expiresAt: Date.now() + 60_000,
  accessToken: 'admin-access-token',
};

describe('BFF allowlist', () => {
  it('allows documented non-payment admin resources', () => {
    expect(isAllowedBffRequest('GET', '/v1/jobs/123')).toBe(true);
    expect(isAllowedBffRequest('POST', '/v1/disputes/1/resolve')).toBe(true);
  });

  it('blocks payment, payout, traversal, and unsupported methods', () => {
    expect(isAllowedBffRequest('GET', '/v1/payments/1')).toBe(false);
    expect(isAllowedBffRequest('GET', '/v1/payouts')).toBe(false);
    expect(isAllowedBffRequest('GET', '/v1/jobs/../../admin')).toBe(false);
    expect(isAllowedBffRequest('PUT', '/v1/jobs/1')).toBe(false);
    expect(isAllowedBffRequest('DELETE', '/v1/jobs/1')).toBe(false);
  });

  it('encodes path segments and keeps the API host', () => {
    const target = bffDestination('https://api.example.com', ['jobs', 'a b'], '?limit=10');
    expect(target.origin).toBe('https://api.example.com');
    expect(target.pathname).toBe('/v1/jobs/a%20b');
    expect(target.search).toBe('?limit=10');
  });

  it('forwards the admin token server-side and never returns cookies', async () => {
    let seen: { url: string; authorization: string | null } | null = null;
    const response = await forwardBff({
      request: new Request('https://admin.example.com/api/bff/jobs/1', {
        method: 'GET',
        headers: { cookie: 'browser-cookie=1' },
      }),
      session,
      apiBaseUrl: 'https://api.example.com',
      path: ['jobs', '1'],
      fetchImpl: async (input, init) => {
        const headers = new Headers(init?.headers);
        seen = { url: String(input), authorization: headers.get('authorization') };
        return new Response('{"id":"1"}', {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'set-cookie': 'leak=1',
          },
        });
      },
    });

    expect(seen).toEqual({
      url: 'https://api.example.com/v1/jobs/1',
      authorization: 'Bearer admin-access-token',
    });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses a path outside the allowlist even if the route is reached', async () => {
    await expect(
      forwardBff({
        request: new Request('https://admin.example.com/api/bff/payments/1'),
        session,
        apiBaseUrl: 'https://api.example.com',
        path: ['payments', '1'],
      }),
    ).rejects.toBeInstanceOf(BffError);
  });
});
