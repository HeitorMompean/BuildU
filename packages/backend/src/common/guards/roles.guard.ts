// R03-C: enforces local roles declared with @RequireRoles().
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthException } from '../../modules/auth/auth.errors.js';
import { REQUIRE_ROLES_KEY } from '../decorators/require-roles.decorator.js';
import type { LocalRole } from '../../modules/auth/principal.js';
import type { AuthenticatedRequest } from './request-principal.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required =
      this.reflector.getAllAndOverride<readonly LocalRole[]>(REQUIRE_ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (required.length === 0) return true;

    const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!principal) {
      throw new AuthException('AUTH_TOKEN_MISSING', 'Authentication is required');
    }
    if (!required.every((role) => principal.roles.includes(role))) {
      throw new AuthException('AUTH_ROLE_REQUIRED', 'Account does not have the required role');
    }
    return true;
  }
}
