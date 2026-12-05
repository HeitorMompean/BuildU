/**
 * Synthetic credential material.
 *
 * No token here is (or ever was) valid: they are unsigned, expired, malformed
 * or signed with a throwaway key. Nothing contacts Cognito, and no real secret
 * appears in this file.
 */

export interface SyntheticToken {
  readonly key: string;
  /** What the token is pretending to be, for the attack matrix. */
  readonly claims: {
    readonly sub: string;
    readonly role?: string;
    readonly exp: number;
    readonly iss?: string;
    readonly aud?: string;
  };
  readonly token: string;
  readonly authorizationHeader: string;
  /** What a correct verifier must decide about this token. */
  readonly expected: 'reject';
}

const ISSUER = 'https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_SYNTHETIC';
const SYNTHETIC_ADMIN_ID = '99999999-9999-4999-8999-999999999999';
const SYNTHETIC_CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';

function base64url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

interface Claims {
  readonly sub: string;
  readonly role?: string;
  readonly exp: number;
  readonly iss?: string;
  readonly aud?: string;
}

/**
 * Builds a JWT-shaped token that is NOT signed. A verifier that checks the
 * signature rejects it; `alg: none` is the classic forgery attempt.
 */
export function unsignedToken(claims: Claims, header: Record<string, unknown> = { alg: 'none', typ: 'JWT' }): string {
  return [base64url(JSON.stringify(header)), base64url(JSON.stringify(claims)), ''].join('.');
}

/** JWT shaped, with a signature that cannot verify against any key. */
export function forgedToken(claims: Claims, keyId = 'synthetic-key'): string {
  const header = { alg: 'RS256', typ: 'JWT', kid: keyId };
  const signature = base64url('forged-signature-not-signed-by-anyone');
  return [base64url(JSON.stringify(header)), base64url(JSON.stringify(claims)), signature].join('.');
}

export function unexpiredClaims(
  sub: string,
  options: { role?: string; nowSeconds?: number; lifetimeSeconds?: number } = {},
): Claims {
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  return {
    sub,
    ...(options.role !== undefined ? { role: options.role } : {}),
    exp: now + (options.lifetimeSeconds ?? 3600),
    iss: ISSUER,
    aud: 'synthetic-client',
  };
}

export function expiredClaims(
  sub: string,
  options: { role?: string; nowSeconds?: number } = {},
): Claims {
  return unexpiredClaims(sub, { ...options, lifetimeSeconds: -60 });
}

function fixture(key: string, claims: Claims, token: string): SyntheticToken {
  return { key, claims, token, authorizationHeader: `Bearer ${token}`, expected: 'reject' };
}

export const FORGED_ADMIN_TOKEN = fixture(
  'forged-admin',
  unexpiredClaims(SYNTHETIC_ADMIN_ID, { role: 'admin' }),
  forgedToken(unexpiredClaims(SYNTHETIC_ADMIN_ID, { role: 'admin' })),
);

export const UNSIGNED_ROLE_SWAP_TOKEN = fixture(
  'unsigned-role-swap',
  unexpiredClaims(SYNTHETIC_CUSTOMER_ID, { role: 'admin' }),
  unsignedToken(unexpiredClaims(SYNTHETIC_CUSTOMER_ID, { role: 'admin' })),
);

export const EXPIRED_ADMIN_TOKEN = fixture(
  'expired-admin',
  expiredClaims(SYNTHETIC_ADMIN_ID, { role: 'admin' }),
  forgedToken(expiredClaims(SYNTHETIC_ADMIN_ID, { role: 'admin' })),
);

export const MALFORMED_TOKEN = fixture('malformed', { sub: '', exp: 0 }, 'not-a-jwt');

export const ALGORITHM_CONFUSION_TOKEN = fixture(
  'algorithm-confusion',
  unexpiredClaims(SYNTHETIC_ADMIN_ID),
  (() => {
    const claims = unexpiredClaims(SYNTHETIC_ADMIN_ID);
    const header = { alg: 'HS256', typ: 'JWT' };
    return [
      base64url(JSON.stringify(header)),
      base64url(JSON.stringify(claims)),
      base64url('signed-with-the-public-key-as-an-hmac-secret'),
    ].join('.');
  })(),
);

/** Claims that are internally inconsistent: a worker subject with an admin role. */
export const ROLE_CONFUSION_TOKEN = fixture(
  'role-confusion',
  unexpiredClaims(SYNTHETIC_CUSTOMER_ID, { role: 'admin', lifetimeSeconds: 600 }),
  forgedToken(unexpiredClaims(SYNTHETIC_CUSTOMER_ID, { role: 'admin', lifetimeSeconds: 600 })),
);

/** What a host usually forwards; the value is never a usable credential here. */
export const INVALID_AUTHORIZATION_HEADERS: readonly { key: string; header: string }[] = [
  { key: 'empty-bearer', header: 'Bearer ' },
  { key: 'not-bearer', header: 'Basic dXNlcjpwYXNz' },
  { key: 'raw-token', header: 'synthetic-raw-token' },
  { key: 'double-bearer', header: 'Bearer Bearer synthetic' },
  { key: FORGED_ADMIN_TOKEN.key, header: FORGED_ADMIN_TOKEN.authorizationHeader },
  { key: UNSIGNED_ROLE_SWAP_TOKEN.key, header: UNSIGNED_ROLE_SWAP_TOKEN.authorizationHeader },
  { key: EXPIRED_ADMIN_TOKEN.key, header: EXPIRED_ADMIN_TOKEN.authorizationHeader },
  { key: MALFORMED_TOKEN.key, header: MALFORMED_TOKEN.authorizationHeader },
  { key: ALGORITHM_CONFUSION_TOKEN.key, header: ALGORITHM_CONFUSION_TOKEN.authorizationHeader },
];

/** True when a value is JWT shaped; used to prove we never emit a fake secret. */
export function looksLikeJwt(value: string): boolean {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(value);
}
