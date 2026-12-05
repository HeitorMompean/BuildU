import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  authorizeUrl,
  createPkcePair,
  exchangeCode,
  groupsOf,
  sealSession,
  verifyIdToken,
  type AdminSession,
  type SigningKey,
} from '../../../../server/auth';
import { issuerFor, requireIdentityConfig } from '../../../../server/config';
import { SESSION_COOKIE } from '../../../../server/session';

export const dynamic = 'force-dynamic';

const STATE_COOKIE = 'hs_admin_state';
const VERIFIER_COOKIE = 'hs_admin_verifier';
const NONCE_COOKIE = 'hs_admin_nonce';

function cookiesAreSecure(origin: string): boolean {
  return origin.startsWith('https://');
}

async function loadJwks(issuer: string): Promise<readonly SigningKey[]> {
  const response = await fetch(`${issuer}/.well-known/jwks.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error('jwks unavailable');
  const body = (await response.json()) as { keys?: unknown[] };
  const keys: SigningKey[] = [];
  for (const candidate of body.keys ?? []) {
    if (typeof candidate !== 'object' || candidate === null) continue;
    const key = candidate as Record<string, unknown>;
    if (typeof key['kty'] !== 'string' || typeof key['n'] !== 'string' || typeof key['e'] !== 'string') {
      continue;
    }
    keys.push({
      kty: key['kty'],
      n: key['n'],
      e: key['e'],
      ...(typeof key['kid'] === 'string' ? { kid: key['kid'] } : {}),
      ...(typeof key['alg'] === 'string' ? { alg: key['alg'] } : {}),
    });
  }
  return keys;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ cognito: string[] }> },
): Promise<Response> {
  const { cognito } = await context.params;
  const action = cognito[0];

  let config: ReturnType<typeof requireIdentityConfig>;
  try {
    config = requireIdentityConfig();
  } catch {
    return NextResponse.redirect(new URL('/sign-in?error=configuration', request.url));
  }

  const store = await cookies();
  const secure = cookiesAreSecure(config.adminOrigin);
  const redirectUri = new URL('/api/auth/callback', config.adminOrigin).toString();
  const issuer = issuerFor(config);

  if (action === 'sign-in') {
    const { verifier, challenge } = createPkcePair();
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    const options = {
      httpOnly: true,
      secure,
      sameSite: 'lax' as const,
      path: '/api/auth',
      maxAge: 600,
    };
    store.set(STATE_COOKIE, state, options);
    store.set(VERIFIER_COOKIE, verifier, options);
    store.set(NONCE_COOKIE, nonce, options);
    return NextResponse.redirect(
      authorizeUrl({
        domain: config.cognitoDomain,
        clientId: config.cognitoAdminClientId,
        redirectUri,
        state,
        challenge,
      }),
    );
  }

  if (action === 'sign-out') {
    store.delete(SESSION_COOKIE);
    return NextResponse.redirect(new URL('/sign-in', config.adminOrigin));
  }

  if (action === 'callback') {
    const url = new URL(request.url);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const expectedState = store.get(STATE_COOKIE)?.value;
    const verifier = store.get(VERIFIER_COOKIE)?.value;
    const nonce = store.get(NONCE_COOKIE)?.value ?? null;

    if (!code || !state || !expectedState || state !== expectedState || !verifier) {
      return NextResponse.redirect(new URL('/sign-in?error=state', config.adminOrigin));
    }

    try {
      const tokens = await exchangeCode({
        domain: config.cognitoDomain,
        clientId: config.cognitoAdminClientId,
        redirectUri,
        code,
        verifier,
      });
      const jwks = await loadJwks(issuer);
      const claims = verifyIdToken(tokens.idToken, {
        issuer,
        clientId: config.cognitoAdminClientId,
        nonce,
        jwks,
      });

      const session: AdminSession = {
        sub: String(claims['sub'] ?? ''),
        email: typeof claims['email'] === 'string' ? claims['email'] : null,
        name: typeof claims['name'] === 'string' ? claims['name'] : null,
        groups: groupsOf(claims),
        issuer,
        expiresAt: typesafeExpiry(claims['exp']),
        accessToken: tokens.accessToken,
      };
      if (!session.sub) throw new Error('missing subject');

      store.delete(STATE_COOKIE);
      store.delete(VERIFIER_COOKIE);
      store.delete(NONCE_COOKIE);
      store.set(SESSION_COOKIE, sealSession(session, config.sessionSecret), {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: Math.max(60, Math.floor((session.expiresAt - Date.now()) / 1000)),
      });
      return NextResponse.redirect(new URL('/', config.adminOrigin));
    } catch {
      // No token, claim, or provider error detail reaches the browser.
      return NextResponse.redirect(new URL('/sign-in?error=signin', config.adminOrigin));
    }
  }

  return new Response('Not found', { status: 404 });
}

function typesafeExpiry(exp: unknown): number {
  return typeof exp === 'number' ? exp * 1000 : Date.now() + 5 * 60 * 1000;
}
