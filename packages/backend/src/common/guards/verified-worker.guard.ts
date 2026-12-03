// R03-C: requires a worker whose local verification state is `verified`.
// Cognito identity is not proof of worker verification
// (docs/architecture/system-architecture.md §8).
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AuthException } from '../../modules/auth/auth.errors.js';
import type { AuthenticatedRequest } from './request-principal.js';

@Injectable()
export class VerifiedWorkerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!principal) {
      throw new AuthException('AUTH_TOKEN_MISSING', 'Authentication is required');
    }
    if (!principal.roles.includes('worker')) {
      throw new AuthException('AUTH_ROLE_REQUIRED', 'Worker access is required');
    }
    if (principal.workerVerification !== 'verified') {
      throw new AuthException('AUTH_WORKER_NOT_VERIFIED', 'Verified worker access is required');
    }
    return true;
  }
}
