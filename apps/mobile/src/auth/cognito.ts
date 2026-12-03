import type { TokenSet } from './storage.js';

/**
 * Minimal Cognito client for the shell. No Cognito SDK is installed and
 * dependencies are out of scope, so this speaks the documented `InitiateAuth`
 * JSON API directly. Every failure is reduced to a stable code; passwords,
 * tokens, and claims are never logged or included in errors.
 */
export interface CognitoConfig {
  readonly region: string;
  readonly clientId: string;
}

export interface CognitoFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export type CognitoFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<CognitoFetchResponse>;

export type AuthFailureCode =
  | 'AUTH_NOT_CONFIGURED'
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_CHALLENGE_REQUIRED'
  | 'AUTH_UNAVAILABLE';

export class AuthError extends Error {
  constructor(readonly code: AuthFailureCode) {
    super(code);
    this.name = 'AuthError';
  }
}

export function isCognitoConfigured(
  config: Partial<CognitoConfig> | null | undefined,
): config is CognitoConfig {
  return Boolean(config?.region && config?.clientId);
}

function base64UrlToBase64(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
}

/** UX-only decode. The API verifies the signature; nothing here is trusted. */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  const [, payload] = token.split('.');
  if (!payload) return {};
  try {
    const json = atob(base64UrlToBase64(payload));
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export type AppRole = 'customer' | 'worker';

export function roleFromClaims(claims: Record<string, unknown>): AppRole | null {
  const explicit = claims['custom:role'];
  if (explicit === 'customer' || explicit === 'worker') return explicit;
  const groups = claims['cognito:groups'];
  if (Array.isArray(groups)) {
    if (groups.includes('workers')) return 'worker';
    if (groups.includes('customers')) return 'customer';
  }
  return null;
}

interface AuthenticationResult {
  readonly AccessToken?: unknown;
  readonly IdToken?: unknown;
  readonly RefreshToken?: unknown;
  readonly ExpiresIn?: unknown;
}

function readResult(payload: unknown): AuthenticationResult | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const result = (payload as { AuthenticationResult?: unknown }).AuthenticationResult;
  return typeof result === 'object' && result !== null
    ? (result as AuthenticationResult)
    : null;
}

const ENDPOINT = (region: string): string => `https://cognito-idp.${region}.amazonaws.com/`;

export class CognitoAuthClient {
  constructor(
    private readonly config: CognitoConfig,
    private readonly fetchImpl: CognitoFetch = (url, init) => fetch(url, init),
  ) {}

  async signIn(email: string, password: string): Promise<TokenSet> {
    return this.authenticate('USER_PASSWORD_AUTH', {
      USERNAME: email,
      PASSWORD: password,
    });
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    return this.authenticate('REFRESH_TOKEN_AUTH', { REFRESH_TOKEN: refreshToken });
  }

  private async authenticate(
    flow: 'USER_PASSWORD_AUTH' | 'REFRESH_TOKEN_AUTH',
    parameters: Record<string, string>,
  ): Promise<TokenSet> {
    let response: CognitoFetchResponse;
    try {
      response = await this.fetchImpl(ENDPOINT(this.config.region), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-amz-json-1.1',
          'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth',
        },
        body: JSON.stringify({
          AuthFlow: flow,
          ClientId: this.config.clientId,
          AuthParameters: parameters,
        }),
      });
    } catch {
      throw new AuthError('AUTH_UNAVAILABLE');
    }

    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const type =
        typeof payload === 'object' && payload !== null
          ? String((payload as { __type?: unknown }).__type ?? '')
          : '';
      if (type.includes('NotAuthorizedException') || type.includes('UserNotFoundException')) {
        throw new AuthError('AUTH_INVALID_CREDENTIALS');
      }
      if (/challenge|new_password_required|passwordreset|mfa/i.test(type)) {
        throw new AuthError('AUTH_CHALLENGE_REQUIRED');
      }
      throw new AuthError('AUTH_UNAVAILABLE');
    }

    const result = readResult(payload);
    if (
      !result ||
      typeof result.AccessToken !== 'string' ||
      typeof result.IdToken !== 'string' ||
      typeof result.ExpiresIn !== 'number'
    ) {
      throw new AuthError('AUTH_UNAVAILABLE');
    }

    return {
      accessToken: result.AccessToken,
      idToken: result.IdToken,
      ...(typeof result.RefreshToken === 'string' ? { refreshToken: result.RefreshToken } : {}),
      expiresAt: Date.now() + result.ExpiresIn * 1000,
    };
  }
}
