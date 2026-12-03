import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CognitoTokenService,
  type CognitoAuthErrorCode,
} from '../../src/providers/cognito/cognito-token.service.js';
import { HttpJwksCache, mintToken } from './support/cognito-testkit.js';
import { createAuthTestEnvironment, type AuthTestEnvironment } from './support/test-environment.js';

let env: AuthTestEnvironment;

beforeAll(async () => {
  env = await createAuthTestEnvironment();
});

afterAll(async () => {
  await env.stop();
});

function customerToken(overrides: Partial<Parameters<typeof mintToken>[0]> = {}) {
  return mintToken({
    keys: env.keys,
    issuer: env.customerIssuer,
    clientId: env.customerClientId,
    ...overrides,
  });
}

async function expectCode(promise: Promise<unknown>, code: CognitoAuthErrorCode): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: 'CognitoAuthError', code });
}

describe('CognitoTokenService', () => {
  it('accepts a valid customer access token and returns only identity facts', async () => {
    const token = customerToken({ subject: 'subject-customer' });
    const verified = await env.tokenService.verifyAccessToken(token, 'customer');
    expect(verified).toEqual({
      subject: 'subject-customer',
      pool: 'customer',
      clientId: env.customerClientId,
      tokenUse: 'access',
      issuedAt: expect.any(Number),
      expiresAt: expect.any(Number),
      username: 'synthetic-user',
    });
  });

  it('accepts a valid admin access token from the admin pool', async () => {
    const token = mintToken({
      keys: env.keys,
      issuer: env.adminIssuer,
      clientId: env.adminClientId,
      subject: 'subject-admin',
    });
    const verified = await env.tokenService.verifyAccessToken(token, 'admin');
    expect(verified.pool).toBe('admin');
    expect(verified.subject).toBe('subject-admin');
  });

  it('rejects a customer token presented to the admin pool (pool/token confusion)', async () => {
    await expectCode(env.tokenService.verifyAccessToken(customerToken(), 'admin'), 'AUTH_TOKEN_INVALID');
  });

  it('rejects an admin token presented to the customer pool', async () => {
    const token = mintToken({
      keys: env.keys,
      issuer: env.adminIssuer,
      clientId: env.adminClientId,
    });
    await expectCode(env.tokenService.verifyAccessToken(token, 'customer'), 'AUTH_TOKEN_INVALID');
  });

  it('rejects a wrong issuer even with a valid signature', async () => {
    const token = customerToken({ issuer: 'https://cognito-idp.us-east-1.amazonaws.com/evil' });
    await expectCode(env.tokenService.verifyAccessToken(token, 'customer'), 'AUTH_TOKEN_INVALID');
  });

  it('rejects a wrong client id', async () => {
    await expectCode(
      env.tokenService.verifyAccessToken(customerToken({ clientId: 'other-client' }), 'customer'),
      'AUTH_TOKEN_INVALID',
    );
  });

  it('rejects an ID token where an access token is required', async () => {
    await expectCode(
      env.tokenService.verifyAccessToken(customerToken({ tokenUse: 'id' }), 'customer'),
      'AUTH_TOKEN_INVALID',
    );
  });

  it('rejects an expired token', async () => {
    await expectCode(
      env.tokenService.verifyAccessToken(customerToken({ expiresInSeconds: -60 }), 'customer'),
      'AUTH_TOKEN_EXPIRED',
    );
  });

  it('rejects a tampered signature', async () => {
    const token = customerToken();
    const [header, payload, signature] = token.split('.');
    const tampered = `${header}.${payload}.${signature?.slice(0, -2)}AA`;
    await expectCode(env.tokenService.verifyAccessToken(tampered, 'customer'), 'AUTH_TOKEN_INVALID');
  });

  it('rejects alg=none', async () => {
    await expectCode(
      env.tokenService.verifyAccessToken(customerToken({ alg: 'none' }), 'customer'),
      'AUTH_TOKEN_INVALID',
    );
  });

  it('rejects HS256 algorithm confusion signed with the public key', async () => {
    await expectCode(
      env.tokenService.verifyAccessToken(customerToken({ alg: 'HS256' }), 'customer'),
      'AUTH_TOKEN_INVALID',
    );
  });

  it('rejects an unknown key id', async () => {
    await expectCode(
      env.tokenService.verifyAccessToken(customerToken({ kid: 'unknown-key' }), 'customer'),
      'AUTH_TOKEN_INVALID',
    );
  });

  it('rejects missing, empty, and oversized tokens', async () => {
    await expectCode(env.tokenService.verifyAccessToken('', 'customer'), 'AUTH_TOKEN_INVALID');
    await expectCode(env.tokenService.verifyAccessToken('x'.repeat(20_000), 'customer'), 'AUTH_TOKEN_INVALID');
  });

  it('fails closed with a typed error when the service has no configuration', async () => {
    const unconfigured = new CognitoTokenService(null);
    await expectCode(unconfigured.verifyAccessToken('anything', 'customer'), 'AUTH_NOT_CONFIGURED');
  });

  it('caches the JWKS across verifications (one fetch, not one per request)', async () => {
    const service = new CognitoTokenService(env.config, {
      jwksCache: new HttpJwksCache(env.server),
    });
    const before = env.server.hits;
    await service.verifyAccessToken(customerToken(), 'customer');
    await service.verifyAccessToken(customerToken(), 'customer');
    await service.verifyAccessToken(customerToken(), 'customer');
    expect(env.server.hits - before).toBe(1);
  });

  it('returns JWKS-unavailable on fetch failure and recovers without a retry storm', async () => {
    const service = new CognitoTokenService(env.config, {
      jwksCache: new HttpJwksCache(env.server),
    });
    env.server.failing = true;
    const before = env.server.hits;

    await expectCode(service.verifyAccessToken(customerToken(), 'customer'), 'AUTH_JWKS_UNAVAILABLE');
    await expectCode(service.verifyAccessToken(customerToken(), 'customer'), 'AUTH_JWKS_UNAVAILABLE');
    // One fetch attempt per call: no unbounded internal retries.
    expect(env.server.hits - before).toBe(2);

    env.server.failing = false;
    const verified = await service.verifyAccessToken(customerToken(), 'customer');
    expect(verified.subject).toBe('subject-1');
  });
});
