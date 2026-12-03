// R03-C: stable, machine-readable authentication/authorization failures.
// Responses never include token contents, claims, or lookup diagnostics.
import { HttpException, HttpStatus } from '@nestjs/common';
import type { CognitoAuthError } from '../../providers/cognito/cognito-token.service.js';

export type AuthErrorCode =
  | 'AUTH_NOT_CONFIGURED'
  | 'AUTH_TOKEN_MISSING'
  | 'AUTH_TOKEN_INVALID'
  | 'AUTH_TOKEN_EXPIRED'
  | 'AUTH_JWKS_UNAVAILABLE'
  | 'AUTH_ACCOUNT_UNKNOWN'
  | 'AUTH_ACCOUNT_SUSPENDED'
  | 'AUTH_ADMIN_REQUIRED'
  | 'AUTH_ROLE_REQUIRED'
  | 'AUTH_PERMISSION_REQUIRED'
  | 'AUTH_WORKER_NOT_VERIFIED'
  | 'AUTH_OWNERSHIP_REQUIRED';

const STATUS: Record<AuthErrorCode, HttpStatus> = {
  AUTH_NOT_CONFIGURED: HttpStatus.SERVICE_UNAVAILABLE,
  AUTH_TOKEN_MISSING: HttpStatus.UNAUTHORIZED,
  AUTH_TOKEN_INVALID: HttpStatus.UNAUTHORIZED,
  AUTH_TOKEN_EXPIRED: HttpStatus.UNAUTHORIZED,
  AUTH_JWKS_UNAVAILABLE: HttpStatus.UNAUTHORIZED,
  AUTH_ACCOUNT_UNKNOWN: HttpStatus.UNAUTHORIZED,
  AUTH_ACCOUNT_SUSPENDED: HttpStatus.FORBIDDEN,
  AUTH_ADMIN_REQUIRED: HttpStatus.FORBIDDEN,
  AUTH_ROLE_REQUIRED: HttpStatus.FORBIDDEN,
  AUTH_PERMISSION_REQUIRED: HttpStatus.FORBIDDEN,
  AUTH_WORKER_NOT_VERIFIED: HttpStatus.FORBIDDEN,
  AUTH_OWNERSHIP_REQUIRED: HttpStatus.FORBIDDEN,
};

export interface AuthErrorBody {
  readonly code: AuthErrorCode;
  readonly message: string;
}

export class AuthException extends HttpException {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode, message: string, status: HttpStatus = STATUS[code]) {
    super({ code, message } satisfies AuthErrorBody, status);
    this.name = 'AuthException';
    this.code = code;
  }

  get body(): AuthErrorBody {
    return this.getResponse() as AuthErrorBody;
  }
}

export function fromCognitoError(error: CognitoAuthError): AuthException {
  return new AuthException(error.code, error.message);
}
