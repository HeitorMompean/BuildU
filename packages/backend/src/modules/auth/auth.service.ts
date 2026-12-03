// R03-C: authentication service. Verifies the Cognito access token, then
// resolves the local account and builds the authorization principal. The
// token's subject is the only identity input; roles, permissions, suspension,
// and worker verification come from the local record.
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  CognitoAuthError,
  CognitoTokenService,
  type CognitoPoolKind,
} from '../../providers/cognito/cognito-token.service.js';
import { AuthException, fromCognitoError } from './auth.errors.js';
import { assertOwnership, type OwnershipOptions } from './ownership.js';
import {
  ACCOUNT_LOOKUP,
  ADMIN_PERMISSIONS,
  type AccountLookup,
  type AdminPermission,
  type AuthenticatedPrincipal,
  type LocalRole,
} from './principal.js';

const KNOWN_PERMISSIONS: readonly string[] = ADMIN_PERMISSIONS;

function localPermissions(accountPermissions: readonly string[] | undefined): readonly AdminPermission[] {
  if (!accountPermissions) return [];
  return accountPermissions.filter((permission): permission is AdminPermission =>
    KNOWN_PERMISSIONS.includes(permission),
  );
}

@Injectable()
export class AuthService {
  constructor(
    private readonly tokens: CognitoTokenService,
    @Optional() @Inject(ACCOUNT_LOOKUP) private readonly accounts?: AccountLookup,
  ) {}

  async authenticate(rawToken: string, pool: CognitoPoolKind): Promise<AuthenticatedPrincipal> {
    let verified;
    try {
      verified = await this.tokens.verifyAccessToken(rawToken, pool);
    } catch (error) {
      if (error instanceof CognitoAuthError) throw fromCognitoError(error);
      throw new AuthException('AUTH_TOKEN_INVALID', 'Access token is invalid');
    }

    if (!this.accounts) {
      throw new AuthException(
        'AUTH_NOT_CONFIGURED',
        'Local account directory is not configured for this environment',
      );
    }

    const account = await this.accounts.findAccount({ subject: verified.subject, pool });
    if (!account) {
      throw new AuthException('AUTH_ACCOUNT_UNKNOWN', 'Account is not registered');
    }
    if (account.status !== 'active') {
      throw new AuthException('AUTH_ACCOUNT_SUSPENDED', 'Account is not active');
    }

    if (pool === 'admin') {
      if (!account.roles.includes('admin')) {
        throw new AuthException('AUTH_ADMIN_REQUIRED', 'Administrator access is required');
      }
    } else if (!account.roles.includes('customer') && !account.roles.includes('worker')) {
      throw new AuthException('AUTH_ROLE_REQUIRED', 'A customer or worker account is required');
    }

    const permissions = pool === 'admin' ? localPermissions(account.adminPermissions) : [];
    const principal: AuthenticatedPrincipal = {
      subject: verified.subject,
      pool,
      userId: account.userId,
      roles: [...account.roles],
      permissions,
      token: {
        clientId: verified.clientId,
        issuedAt: verified.issuedAt,
        expiresAt: verified.expiresAt,
      },
      ...(account.worker ? { workerVerification: account.worker.verification } : {}),
    };
    return principal;
  }

  requireRole(principal: AuthenticatedPrincipal, role: LocalRole): void {
    if (!principal.roles.includes(role)) {
      throw new AuthException('AUTH_ROLE_REQUIRED', `${role} access is required`);
    }
  }

  requirePermission(principal: AuthenticatedPrincipal, permission: string): void {
    if (principal.pool !== 'admin' || !principal.roles.includes('admin')) {
      throw new AuthException('AUTH_ADMIN_REQUIRED', 'Administrator access is required');
    }
    if (!principal.permissions.includes(permission)) {
      throw new AuthException('AUTH_PERMISSION_REQUIRED', 'Administrator permission is required');
    }
  }

  requireVerifiedWorker(principal: AuthenticatedPrincipal): void {
    if (principal.workerVerification !== 'verified') {
      throw new AuthException('AUTH_WORKER_NOT_VERIFIED', 'Verified worker access is required');
    }
  }

  assertOwnership(
    principal: AuthenticatedPrincipal,
    ownerUserId: string,
    options: OwnershipOptions = {},
  ): void {
    assertOwnership(principal, ownerUserId, options);
  }
}
