// R03-C: enforces locally granted admin permissions declared with
// @RequirePermissions(). Token groups/claims can never satisfy this guard.
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthException } from '../../modules/auth/auth.errors.js';
import { REQUIRE_PERMISSIONS_KEY } from '../decorators/require-permissions.decorator.js';
import type { AuthenticatedRequest } from './request-principal.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required =
      this.reflector.getAllAndOverride<readonly string[]>(REQUIRE_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (required.length === 0) return true;

    const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!principal) {
      throw new AuthException('AUTH_TOKEN_MISSING', 'Authentication is required');
    }
    if (principal.pool !== 'admin' || !principal.roles.includes('admin')) {
      throw new AuthException('AUTH_ADMIN_REQUIRED', 'Administrator access is required');
    }
    const missing = required.filter((permission) => !principal.permissions.includes(permission));
    if (missing.length > 0) {
      throw new AuthException('AUTH_PERMISSION_REQUIRED', 'Administrator permission is required');
    }
    return true;
  }
}
