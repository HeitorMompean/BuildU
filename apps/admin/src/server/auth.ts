import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  randomBytes,
  verify as verifySignature,
  type JsonWebKey,
} from 'node:crypto';

/**
 * Server-side admin session. Tokens never reach client JavaScript: the session
 * is sealed with AES-256-GCM into an httpOnly cookie and the browser only sees
 * an opaque value.
 */
export interface AdminSession {
  readonly sub: string;
  readonly email: string | null;
  readonly name: string | null;
  readonly groups: readonly string[];
  readonly issuer: string;
  readonly expiresAt: number;
  readonly accessToken: string;
}

const ALGORITHM = 'aes-256-gcm';

function keyFor(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function sealSession(session: AdminSession, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, keyFor(secret), iv);
  const plaintext = JSON.stringify(session);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function unsealSession(value: string, secret: string, now = Date.now()): AdminSession | null {
  const [ivPart, tagPart, dataPart] = value.split('.');
  if (!ivPart || !tagPart || !dataPart) return null;
  try {
    const decipher = createDecipheriv(ALGORITHM, keyFor(secret), Buffer.from(ivPart, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    const session = JSON.parse(plaintext) as AdminSession;
    if (!session.sub || !session.issuer || typeof session.expiresAt !== 'number') return null;
    if (session.expiresAt <= now) return null;
    return session;
  } catch {
    return null;
  }
}

export interface PkcePair {
  readonly verifier: string;
  readonly challenge: string;
}

export function createPkcePair(): PkcePair {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function authorizeUrl(input: {
  domain: string;
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const url = new URL('/oauth2/authorize', input.domain);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export interface SigningKey {
  readonly kty: string;
  readonly n: string;
  readonly e: string;
  readonly kid?: string;
  readonly alg?: string;
}

function headerOf(token: string): { alg?: string; kid?: string } {
  const [header] = token.split('.');
  if (!header) return {};
  try {
    return JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
  } catch {
    return {};
  }
}

export interface VerifyOptions {
  readonly issuer: string;
  readonly clientId: string;
  readonly nonce: string | null;
  readonly jwks: readonly SigningKey[];
  readonly now?: number;
  readonly clockSkewSeconds?: number;
}

export class TokenVerificationError extends Error {
  constructor(readonly reason: string) {
    super(`invalid admin token: ${reason}`);
    this.name = 'TokenVerificationError';
  }
}

/**
 * Verifies the Cognito ID token locally. Only RS256 is accepted, so `alg=none`
 * or a symmetric algorithm can never satisfy verification. Admin authorization
 * additionally requires the configured admin pool issuer and local groups.
 */
export function verifyIdToken(token: string, options: VerifyOptions): Record<string, unknown> {
  const [headerPart, payloadPart, signaturePart] = token.split('.');
  if (!headerPart || !payloadPart || !signaturePart) throw new TokenVerificationError('malformed');

  const header = headerOf(token);
  if (header.alg !== 'RS256') throw new TokenVerificationError('algorithm');
  const jwk = options.jwks.find((candidate) => candidate.kid === header.kid);
  if (!jwk) throw new TokenVerificationError('unknown-key');

  const key = createPublicKey({
    key: { kty: jwk.kty, n: jwk.n, e: jwk.e } satisfies JsonWebKey,
    format: 'jwk',
  });
  const valid = verifySignature(
    'RSA-SHA256',
    Buffer.from(`${headerPart}.${payloadPart}`),
    key,
    Buffer.from(signaturePart, 'base64url'),
  );
  if (!valid) throw new TokenVerificationError('signature');

  const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const skew = options.clockSkewSeconds ?? 60;

  if (payload['iss'] !== options.issuer) throw new TokenVerificationError('issuer');
  if (payload['aud'] !== options.clientId) throw new TokenVerificationError('audience');
  if (payload['token_use'] !== 'id') throw new TokenVerificationError('token-use');
  if (typeof payload['exp'] !== 'number' || payload['exp'] + skew < now) {
    throw new TokenVerificationError('expired');
  }
  if (typeof payload['iat'] !== 'number' || payload['iat'] - skew > now) {
    throw new TokenVerificationError('issued-at');
  }
  if (options.nonce !== null && payload['nonce'] !== options.nonce) {
    throw new TokenVerificationError('nonce');
  }
  return payload;
}

export interface TokenEndpointResult {
  readonly idToken: string;
  readonly accessToken: string;
  readonly refreshToken?: string;
  readonly expiresIn: number;
}

export async function exchangeCode(input: {
  domain: string;
  clientId: string;
  redirectUri: string;
  code: string;
  verifier: string;
  fetchImpl?: typeof fetch;
}): Promise<TokenEndpointResult> {
  const response = await (input.fetchImpl ?? fetch)(new URL('/oauth2/token', input.domain), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: input.clientId,
      redirect_uri: input.redirectUri,
      code: input.code,
      code_verifier: input.verifier,
    }),
  });
  if (!response.ok) throw new TokenVerificationError('exchange');
  const body = (await response.json()) as Record<string, unknown>;
  if (typeof body['id_token'] !== 'string' || typeof body['access_token'] !== 'string') {
    throw new TokenVerificationError('exchange');
  }
  return {
    idToken: body['id_token'],
    accessToken: body['access_token'],
    ...(typeof body['refresh_token'] === 'string' ? { refreshToken: body['refresh_token'] } : {}),
    expiresIn: typeof body['expires_in'] === 'number' ? body['expires_in'] : 3600,
  };
}

export function groupsOf(payload: Record<string, unknown>): string[] {
  const groups = payload['cognito:groups'];
  return Array.isArray(groups) ? groups.filter((group): group is string => typeof group === 'string') : [];
}
