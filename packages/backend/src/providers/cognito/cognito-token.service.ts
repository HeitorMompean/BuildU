// R03-C: Cognito access-token verification.
//
// Uses the preinstalled aws-jwt-verify (v4) CognitoJwtVerifier, which enforces:
// RS256 signature against the pool JWKS, issuer, expiry, token_use, and the
// access-token client_id claim. ID tokens, tokens from the other pool, and
// algorithm-confusion attempts (alg=none / HS256) are rejected by the library.
//
// JWKS caching is the verifier's own in-memory cache: one verifier per pool is
// created lazily and reused, so keys are fetched once and a failed fetch does
// not trigger a retry loop. Failures surface as typed errors; callers map them
// to safe HTTP responses. Tokens and claims are never logged.
import { CognitoJwtVerifier } from 'aws-jwt-verify/cognito-verifier';
import type { CognitoAccessTokenPayload } from 'aws-jwt-verify/jwt-model';
import {
  FetchError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwkValidationError,
  JwtExpiredError,
  JwtInvalidAudienceError,
  JwtInvalidIssuerError,
  JwtInvalidSignatureAlgorithmError,
  JwtInvalidSignatureError,
  JwtNotBeforeError,
  JwtParseError,
  JwtWithoutValidKidError,
  KidNotFoundInJwksError,
  CognitoJwtInvalidClientIdError,
  CognitoJwtInvalidGroupError,
  CognitoJwtInvalidTokenUseError,
  NonRetryableFetchError,
  WaitPeriodNotYetEndedJwkError,
} from 'aws-jwt-verify/error';
import type { JwksCache } from 'aws-jwt-verify/jwk';
import type { CognitoConfig } from './cognito.config.js';

export type CognitoPoolKind = 'customer' | 'admin';

export type CognitoAuthErrorCode =
  | 'AUTH_NOT_CONFIGURED'
  | 'AUTH_TOKEN_INVALID'
  | 'AUTH_TOKEN_EXPIRED'
  | 'AUTH_JWKS_UNAVAILABLE';

export class CognitoAuthError extends Error {
  constructor(
    readonly code: CognitoAuthErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CognitoAuthError';
  }
}

export interface VerifiedAccessToken {
  readonly subject: string;
  readonly pool: CognitoPoolKind;
  readonly clientId: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly tokenUse: 'access';
  readonly username: string | null;
}

interface AccessTokenVerifier {
  verify(jwt: string): Promise<CognitoAccessTokenPayload>;
}

export interface CognitoTokenServiceOptions {
  /** Override only for tests; production uses the verifier's HTTPS cache. */
  readonly jwksCache?: JwksCache;
}

/** JWKS availability failures are treated as an authentication failure (401). */
const JWKS_FAILURES = [
  FetchError,
  NonRetryableFetchError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwkValidationError,
  WaitPeriodNotYetEndedJwkError,
];

export class CognitoTokenService {
  private readonly verifiers = new Map<CognitoPoolKind, AccessTokenVerifier>();

  constructor(
    private readonly config: CognitoConfig | null,
    private readonly options: CognitoTokenServiceOptions = {},
  ) {}

  async verifyAccessToken(token: string, pool: CognitoPoolKind): Promise<VerifiedAccessToken> {
    if (!this.config) {
      throw new CognitoAuthError(
        'AUTH_NOT_CONFIGURED',
        'Cognito pools are not configured for this environment',
      );
    }
    if (typeof token !== 'string' || token.length === 0 || token.length > 16_384) {
      throw new CognitoAuthError('AUTH_TOKEN_INVALID', 'Access token is missing or malformed');
    }

    let payload: CognitoAccessTokenPayload;
    try {
      payload = await this.verifier(pool).verify(token);
    } catch (error) {
      throw mapVerificationError(error);
    }

    return {
      subject: payload.sub,
      pool,
      clientId: payload.client_id,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
      tokenUse: 'access',
      username: typeof payload.username === 'string' ? payload.username : null,
    };
  }

  private verifier(pool: CognitoPoolKind): AccessTokenVerifier {
    const existing = this.verifiers.get(pool);
    if (existing) return existing;

    const poolConfig = this.config?.[pool];
    if (!poolConfig) {
      throw new CognitoAuthError(
        'AUTH_NOT_CONFIGURED',
        `Cognito ${pool} pool is not configured for this environment`,
      );
    }

    const verifier = CognitoJwtVerifier.create(
      {
        userPoolId: poolConfig.userPoolId,
        tokenUse: 'access',
        clientId: poolConfig.clientId,
        jwksUri: poolConfig.jwksUri,
      },
      this.options.jwksCache ? { jwksCache: this.options.jwksCache } : undefined,
    ) as unknown as AccessTokenVerifier;

    this.verifiers.set(pool, verifier);
    return verifier;
  }
}

function mapVerificationError(error: unknown): CognitoAuthError {
  if (error instanceof JwtExpiredError || error instanceof JwtNotBeforeError) {
    return new CognitoAuthError('AUTH_TOKEN_EXPIRED', 'Access token is not valid at this time');
  }
  if (JWKS_FAILURES.some((type) => error instanceof type)) {
    return new CognitoAuthError('AUTH_JWKS_UNAVAILABLE', 'Token verification is unavailable');
  }
  if (
    error instanceof JwtInvalidSignatureError ||
    error instanceof JwtInvalidSignatureAlgorithmError ||
    error instanceof JwtParseError ||
    error instanceof JwtInvalidIssuerError ||
    error instanceof JwtInvalidAudienceError ||
    error instanceof CognitoJwtInvalidTokenUseError ||
    error instanceof CognitoJwtInvalidClientIdError ||
    error instanceof CognitoJwtInvalidGroupError ||
    error instanceof JwtWithoutValidKidError ||
    error instanceof KidNotFoundInJwksError
  ) {
    return new CognitoAuthError('AUTH_TOKEN_INVALID', 'Access token is invalid');
  }
  return new CognitoAuthError('AUTH_TOKEN_INVALID', 'Access token is invalid');
}

