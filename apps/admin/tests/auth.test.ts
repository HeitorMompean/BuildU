import { generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  TokenVerificationError,
  createPkcePair,
  sealSession,
  unsealSession,
  verifyIdToken,
  type AdminSession,
} from '../src/server/auth.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' }) as JsonWebKey & { kty: string; n: string; e: string };
const jwks = [{ kty: jwk.kty, n: jwk.n, e: jwk.e, kid: 'test-key' }];
const issuer = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_TEST';
const clientId = 'admin-client';
const now = Date.UTC(2026, 0, 2, 12, 0, 0);

function token(
  overrides: Record<string, unknown> = {},
  header: Record<string, unknown> = { alg: 'RS256', kid: 'test-key' },
): string {
  const payload = {
    sub: 'admin-sub',
    iss: issuer,
    aud: clientId,
    token_use: 'id',
    exp: Math.floor(now / 1000) + 300,
    iat: Math.floor(now / 1000) - 10,
    nonce: 'nonce-value',
    'cognito:groups': ['admin'],
    ...overrides,
  };
  const headerPart = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = sign('RSA-SHA256', Buffer.from(`${headerPart}.${payloadPart}`), privateKey);
  return `${headerPart}.${payloadPart}.${signature.toString('base64url')}`;
}

const options = { issuer, clientId, nonce: 'nonce-value', jwks, now };

describe('admin token verification', () => {
  it('accepts a correctly signed admin ID token', () => {
    expect(verifyIdToken(token(), options)['sub']).toBe('admin-sub');
  });

  it('rejects the wrong issuer, audience, token use, expiry, and nonce', () => {
    expect(() => verifyIdToken(token({ iss: 'https://evil.example' }), options)).toThrow(
      'issuer',
    );
    expect(() => verifyIdToken(token({ aud: 'other' }), options)).toThrow('audience');
    expect(() => verifyIdToken(token({ token_use: 'access' }), options)).toThrow('token-use');
    expect(() => verifyIdToken(token({ exp: 1 }), options)).toThrow('expired');
    expect(() => verifyIdToken(token({ nonce: 'other' }), options)).toThrow('nonce');
  });

  it('rejects algorithm confusion, unknown keys, and tampering', () => {
    expect(() => verifyIdToken(token({}, { alg: 'none' }), options)).toThrow('algorithm');
    expect(() => verifyIdToken(token({}, { alg: 'HS256' }), options)).toThrow('algorithm');
    expect(() => verifyIdToken(token({}, { alg: 'RS256', kid: 'other' }), options)).toThrow(
      'unknown-key',
    );
    const valid = token();
    const [header, _payload, signature] = valid.split('.');
    const tampered = `${header}.${Buffer.from('{"sub":"attacker"}').toString('base64url')}.${signature}`;
    expect(() => verifyIdToken(tampered, options)).toThrow(TokenVerificationError);
  });

  it('makes PKCE verifier and challenge consistent', () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier.length).toBeGreaterThan(30);
    expect(challenge).not.toBe(verifier);
  });
});

const secret = 'test-session-secret-that-is-long-enough';
const session: AdminSession = {
  sub: 'admin-sub',
  email: 'admin@example.com',
  name: 'Admin',
  groups: ['admin'],
  issuer,
  expiresAt: Date.now() + 60_000,
  accessToken: 'access-token-value',
};

describe('encrypted admin session cookie', () => {
  it('round-trips a session and hides its contents', () => {
    const sealed = sealSession(session, secret);
    expect(sealed).not.toContain('access-token-value');
    expect(unsealSession(sealed, secret)?.sub).toBe('admin-sub');
  });

  it('rejects a tampered value and the wrong secret', () => {
    const sealed = sealSession(session, secret);
    const tampered = `${sealed.slice(0, -3)}abc`;
    expect(unsealSession(tampered, secret)).toBeNull();
    expect(unsealSession(sealed, 'another-secret-that-is-long-enough')).toBeNull();
  });

  it('rejects an expired session', () => {
    const sealed = sealSession({ ...session, expiresAt: Date.now() - 1 }, secret);
    expect(unsealSession(sealed, secret)).toBeNull();
  });
});
