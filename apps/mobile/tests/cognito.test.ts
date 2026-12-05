import { describe, expect, it } from 'vitest';
import {
  AuthError,
  CognitoAuthClient,
  decodeJwtPayload,
  isCognitoConfigured,
  roleFromClaims,
  type CognitoFetchResponse,
} from '../src/auth/cognito.js';

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown): string =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'RS256' })}.${encode(payload)}.signature`;
}

function response(body: unknown, ok = true, status = 200): CognitoFetchResponse {
  return { ok, status, json: async () => body };
}

describe('Cognito client', () => {
  it('requires both region and client id to be configured', () => {
    expect(isCognitoConfigured({ region: 'eu-west-1' })).toBe(false);
    expect(isCognitoConfigured({ region: 'eu-west-1', clientId: 'client' })).toBe(true);
  });

  it('decodes claims for UX routing and maps documented roles', () => {
    const token = jwt({ 'custom:role': 'worker', sub: '1' });
    expect(decodeJwtPayload(token)['custom:role']).toBe('worker');
    expect(roleFromClaims(decodeJwtPayload(token))).toBe('worker');
    expect(roleFromClaims({ 'cognito:groups': ['customers'] })).toBe('customer');
    expect(roleFromClaims({})).toBeNull();
    expect(decodeJwtPayload('not-a-jwt')).toEqual({});
  });

  it('exchanges credentials for tokens without exposing them in errors', async () => {
    const calls: string[] = [];
    const client = new CognitoAuthClient(
      { region: 'eu-west-1', clientId: 'client' },
      async (url, init) => {
        calls.push(`${url} ${init.headers['X-Amz-Target'] ?? ''}`);
        expect(JSON.parse(init.body)).toMatchObject({
          AuthFlow: 'USER_PASSWORD_AUTH',
          ClientId: 'client',
        });
        return response({
          AuthenticationResult: {
            AccessToken: 'access',
            IdToken: jwt({ 'custom:role': 'customer' }),
            RefreshToken: 'refresh',
            ExpiresIn: 3600,
          },
        });
      },
    );

    const tokens = await client.signIn('user@example.com', 'correct horse battery staple');
    expect(tokens.accessToken).toBe('access');
    expect(tokens.expiresAt).toBeGreaterThan(Date.now());
    expect(calls[0]).toContain('cognito-idp.eu-west-1.amazonaws.com');
  });

  it('maps credential failures to a stable code with no secret material', async () => {
    const client = new CognitoAuthClient(
      { region: 'eu-west-1', clientId: 'client' },
      async () => response({ __type: 'NotAuthorizedException' }, false, 400),
    );
    await expect(client.signIn('user@example.com', 'wrong')).rejects.toMatchObject({
      code: 'AUTH_INVALID_CREDENTIALS',
    });
    await expect(client.signIn('user@example.com', 'wrong')).rejects.toBeInstanceOf(AuthError);
  });

  it('fails closed on network errors, challenges, and unexpected payloads', async () => {
    const network = new CognitoAuthClient(
      { region: 'eu-west-1', clientId: 'client' },
      async () => {
        throw new Error('offline');
      },
    );
    await expect(network.signIn('a', 'b')).rejects.toMatchObject({ code: 'AUTH_UNAVAILABLE' });

    const challenge = new CognitoAuthClient(
      { region: 'eu-west-1', clientId: 'client' },
      async () => response({ __type: 'NEW_PASSWORD_REQUIRED' }, false, 400),
    );
    await expect(challenge.signIn('a', 'b')).rejects.toMatchObject({
      code: 'AUTH_CHALLENGE_REQUIRED',
    });

    const unexpected = new CognitoAuthClient(
      { region: 'eu-west-1', clientId: 'client' },
      async () => response({}),
    );
    await expect(unexpected.signIn('a', 'b')).rejects.toMatchObject({ code: 'AUTH_UNAVAILABLE' });
  });

  it('refreshes with the refresh-token flow', async () => {
    const client = new CognitoAuthClient(
      { region: 'eu-west-1', clientId: 'client' },
      async (_url, init) => {
        expect(JSON.parse(init.body).AuthFlow).toBe('REFRESH_TOKEN_AUTH');
        return response({
          AuthenticationResult: {
            AccessToken: 'new-access',
            IdToken: jwt({ sub: '1' }),
            ExpiresIn: 60,
          },
        });
      },
    );
    expect((await client.refresh('refresh')).accessToken).toBe('new-access');
  });
});
