// R03-C: authenticates a request with a Cognito *access* token.
//
// The token is verified against the pool selected by @AuthPool(); the default
// is the customer/worker pool, so an admin token can never satisfy a customer
// route (different issuer and client id) or vice versa. On success the local
// principal is attached to the request; no token or claim is logged.
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from '../../modules/auth/auth.service.js';
import { AuthException } from '../../modules/auth/auth.errors.js';
import { AUTH_POOL_KEY } from '../decorators/auth-pool.decorator.js';
import type { CognitoPoolKind } from '../../providers/cognito/cognito-token.service.js';
import type { AuthenticatedRequest } from './request-principal.js';

const BEARER = /^Bearer ([^\s]+)$/i;

export function extractBearerToken(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) {
    throw new AuthException('AUTH_TOKEN_MISSING', 'A bearer access token is required');
  }
  const match = BEARER.exec(value);
  if (!match?.[1]) {
    throw new AuthException('AUTH_TOKEN_INVALID', 'Authorization header is malformed');
  }
  return match[1];
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const pool =
      this.reflector.getAllAndOverride<CognitoPoolKind>(AUTH_POOL_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'customer';

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers?.authorization);
    const principal = await this.auth.authenticate(token, pool);
    request.user = principal;
    return true;
  }
}
