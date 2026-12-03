import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import { AuthException } from '../../src/modules/auth/auth.errors.js';
import { AuthPool } from '../../src/common/decorators/auth-pool.decorator.js';
import { RequirePermissions } from '../../src/common/decorators/require-permissions.decorator.js';
import { RequireRoles } from '../../src/common/decorators/require-roles.decorator.js';
import { JwtAuthGuard } from '../../src/common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../src/common/guards/permissions.guard.js';
import { RolesGuard } from '../../src/common/guards/roles.guard.js';
import { VerifiedWorkerGuard } from '../../src/common/guards/verified-worker.guard.js';
import {
  FakeAccountLookup,
  adminAccount,
  customerAccount,
  workerAccount,
} from './support/accounts.js';
import { mintToken } from './support/cognito-testkit.js';
import { createAuthTestEnvironment, type AuthTestEnvironment } from './support/test-environment.js';

class CustomerRoutes {
  handler(): void {}
}

class AdminRoutes {
  @AuthPool('admin')
  @RequirePermissions('users:read')
  handler(): void {}
}

class WorkerRoutes {
  @RequireRoles('worker')
  handler(): void {}
}

let env: AuthTestEnvironment;
let auth: AuthService;
let lookup: FakeAccountLookup;
const reflector = new Reflector();

beforeAll(async () => {
  env = await createAuthTestEnvironment();
  lookup = new FakeAccountLookup();
  auth = new AuthService(env.tokenService, lookup);
});

afterAll(async () => {
  await env.stop();
});

interface RequestLike {
  headers: Record<string, string | undefined>;
  user?: unknown;
}

function contextFor(
  handler: () => void,
  controller: new () => unknown,
  headers: Record<string, string | undefined>,
): { context: ExecutionContext; request: RequestLike } {
  const request: RequestLike = { headers };
  const context = {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

function customerToken(subject: string): string {
  return mintToken({
    keys: env.keys,
    issuer: env.customerIssuer,
    clientId: env.customerClientId,
    subject,
  });
}

function adminToken(subject: string): string {
  return mintToken({
    keys: env.keys,
    issuer: env.adminIssuer,
    clientId: env.adminClientId,
    subject,
  });
}

async function expectAuthError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(AuthException);
  await expect(promise).rejects.toMatchObject({ code });
}

describe('JwtAuthGuard', () => {
  const guard = (): JwtAuthGuard => new JwtAuthGuard(auth, reflector);

  it('rejects a missing authorization header', async () => {
    const { context } = contextFor(CustomerRoutes.prototype.handler, CustomerRoutes, {});
    await expectAuthError(guard().canActivate(context), 'AUTH_TOKEN_MISSING');
  });

  it('rejects a malformed authorization header', async () => {
    const { context } = contextFor(CustomerRoutes.prototype.handler, CustomerRoutes, {
      authorization: 'Basic abc',
    });
    await expectAuthError(guard().canActivate(context), 'AUTH_TOKEN_INVALID');
  });

  it('attaches the local principal for a valid customer token', async () => {
    lookup.add('customer', 'guard-customer', customerAccount());
    const { context, request } = contextFor(CustomerRoutes.prototype.handler, CustomerRoutes, {
      authorization: `Bearer ${customerToken('guard-customer')}`,
    });
    await expect(guard().canActivate(context)).resolves.toBe(true);
    expect(request.user).toMatchObject({ userId: 'user-customer-1', pool: 'customer' });
  });

  it('will not accept an admin token on a customer route', async () => {
    const token = adminToken('guard-admin');
    const { context } = contextFor(CustomerRoutes.prototype.handler, CustomerRoutes, {
      authorization: `Bearer ${token}`,
    });
    await expectAuthError(guard().canActivate(context), 'AUTH_TOKEN_INVALID');
  });

  it('will not accept a customer token on an admin route', async () => {
    const { context } = contextFor(AdminRoutes.prototype.handler, AdminRoutes, {
      authorization: `Bearer ${customerToken('guard-customer')}`,
    });
    await expectAuthError(guard().canActivate(context), 'AUTH_TOKEN_INVALID');
  });

  it('accepts an admin token on an admin route', async () => {
    lookup.add('admin', 'guard-admin-2', adminAccount());
    const { context, request } = contextFor(AdminRoutes.prototype.handler, AdminRoutes, {
      authorization: `Bearer ${adminToken('guard-admin-2')}`,
    });
    await expect(guard().canActivate(context)).resolves.toBe(true);
    expect(request.user).toMatchObject({ pool: 'admin', userId: 'user-admin-1' });
  });
});

describe('PermissionsGuard', () => {
  const guard = (): PermissionsGuard => new PermissionsGuard(reflector);

  async function principalFor(subject: string, pool: 'customer' | 'admin') {
    if (pool === 'admin') lookup.add('admin', subject, adminAccount({ adminPermissions: ['users:read'] }));
    else lookup.add('customer', subject, customerAccount());
    return auth.authenticate(pool === 'admin' ? adminToken(subject) : customerToken(subject), pool);
  }

  it('allows routes without a permission requirement', () => {
    const { context } = contextFor(CustomerRoutes.prototype.handler, CustomerRoutes, {});
    expect(guard().canActivate(context)).toBe(true);
  });

  it('allows an admin with the local permission', async () => {
    const principal = await principalFor('perm-admin', 'admin');
    const { context, request } = contextFor(AdminRoutes.prototype.handler, AdminRoutes, {});
    request.user = principal;
    expect(guard().canActivate(context)).toBe(true);
  });

  it('denies a customer even if the token claims permissions', async () => {
    const principal = await principalFor('perm-customer', 'customer');
    const { context, request } = contextFor(AdminRoutes.prototype.handler, AdminRoutes, {});
    request.user = principal;
    expect(() => guard().canActivate(context)).toThrowError(
      expect.objectContaining({ code: 'AUTH_ADMIN_REQUIRED' }),
    );
  });

  it('denies an admin without the required permission', async () => {
    lookup.add('admin', 'perm-admin-2', adminAccount({ adminPermissions: ['jobs:read'] }));
    const principal = await auth.authenticate(adminToken('perm-admin-2'), 'admin');
    const { context, request } = contextFor(AdminRoutes.prototype.handler, AdminRoutes, {});
    request.user = principal;
    expect(() => guard().canActivate(context)).toThrowError(
      expect.objectContaining({ code: 'AUTH_PERMISSION_REQUIRED' }),
    );
  });
});

describe('RolesGuard and VerifiedWorkerGuard', () => {
  it('enforces the worker role from local records', async () => {
    lookup.add('customer', 'role-customer', customerAccount());
    const principal = await auth.authenticate(customerToken('role-customer'), 'customer');
    const { context, request } = contextFor(WorkerRoutes.prototype.handler, WorkerRoutes, {});
    request.user = principal;
    expect(() => new RolesGuard(reflector).canActivate(context)).toThrowError(
      expect.objectContaining({ code: 'AUTH_ROLE_REQUIRED' }),
    );
  });

  it('allows a worker through the role guard', async () => {
    lookup.add('customer', 'role-worker', workerAccount());
    const principal = await auth.authenticate(customerToken('role-worker'), 'customer');
    const { context, request } = contextFor(WorkerRoutes.prototype.handler, WorkerRoutes, {});
    request.user = principal;
    expect(new RolesGuard(reflector).canActivate(context)).toBe(true);
  });

  it('requires verified worker state, not just the role', async () => {
    lookup.add('customer', 'worker-pending', workerAccount({ worker: { verification: 'pending' } }));
    const pending = await auth.authenticate(customerToken('worker-pending'), 'customer');
    const { context, request } = contextFor(WorkerRoutes.prototype.handler, WorkerRoutes, {});
    request.user = pending;
    expect(() => new VerifiedWorkerGuard().canActivate(context)).toThrowError(
      expect.objectContaining({ code: 'AUTH_WORKER_NOT_VERIFIED' }),
    );

    lookup.add('customer', 'worker-verified', workerAccount());
    const verified = await auth.authenticate(customerToken('worker-verified'), 'customer');
    request.user = verified;
    expect(new VerifiedWorkerGuard().canActivate(context)).toBe(true);
  });

  it('requires authentication before role checks', () => {
    const { context } = contextFor(WorkerRoutes.prototype.handler, WorkerRoutes, {});
    expect(() => new RolesGuard(reflector).canActivate(context)).toThrowError(
      expect.objectContaining({ code: 'AUTH_TOKEN_MISSING' }),
    );
    expect(() => new VerifiedWorkerGuard().canActivate(context)).toThrowError(
      expect.objectContaining({ code: 'AUTH_TOKEN_MISSING' }),
    );
  });
});
