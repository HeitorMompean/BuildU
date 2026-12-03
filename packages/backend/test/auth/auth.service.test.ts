import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import {
  FakeAccountLookup,
  adminAccount,
  customerAccount,
  workerAccount,
} from './support/accounts.js';
import { mintToken } from './support/cognito-testkit.js';
import { createAuthTestEnvironment, type AuthTestEnvironment } from './support/test-environment.js';

let env: AuthTestEnvironment;

beforeAll(async () => {
  env = await createAuthTestEnvironment();
});

afterAll(async () => {
  await env.stop();
});

function freshAuth(): { auth: AuthService; lookup: FakeAccountLookup } {
  const lookup = new FakeAccountLookup();
  return { auth: new AuthService(env.tokenService, lookup), lookup };
}

function customerToken(subject: string, extraClaims: Record<string, unknown> = {}): string {
  return mintToken({
    keys: env.keys,
    issuer: env.customerIssuer,
    clientId: env.customerClientId,
    subject,
    extraClaims,
  });
}

function adminToken(subject: string, extraClaims: Record<string, unknown> = {}): string {
  return mintToken({
    keys: env.keys,
    issuer: env.adminIssuer,
    clientId: env.adminClientId,
    subject,
    extraClaims,
  });
}

describe('AuthService', () => {
  it('builds a principal from local roles, ignoring token claims', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('customer', 'subject-claims', customerAccount());

    const principal = await auth.authenticate(
      customerToken('subject-claims', {
        'cognito:groups': ['admin'],
        permissions: ['payments:refund'],
        role: 'admin',
      }),
      'customer',
    );

    expect(principal.roles).toEqual(['customer']);
    expect(principal.permissions).toEqual([]);
    expect(principal.userId).toBe('user-customer-1');
    expect(principal.pool).toBe('customer');
  });

  it('rejects an unknown local account', async () => {
    const { auth } = freshAuth();
    await expect(auth.authenticate(customerToken('ghost'), 'customer')).rejects.toMatchObject({
      code: 'AUTH_ACCOUNT_UNKNOWN',
      status: 401,
    });
  });

  it('rejects suspended and deleted accounts with 403', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('customer', 'suspended', customerAccount({ status: 'suspended' }));
    await expect(auth.authenticate(customerToken('suspended'), 'customer')).rejects.toMatchObject({
      code: 'AUTH_ACCOUNT_SUSPENDED',
      status: 403,
    });
  });

  it('rejects a valid admin token whose local account is not an admin', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('admin', 'not-admin', customerAccount({ userId: 'user-customer-2' }));
    await expect(auth.authenticate(adminToken('not-admin'), 'admin')).rejects.toMatchObject({
      code: 'AUTH_ADMIN_REQUIRED',
      status: 403,
    });
  });

  it('takes admin permissions only from the local record and drops unknown ones', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add(
      'admin',
      'admin-1',
      adminAccount({ adminPermissions: ['users:read', 'superuser:everything'] }),
    );

    const principal = await auth.authenticate(
      adminToken('admin-1', {
        'cognito:groups': ['superadmin'],
        permissions: ['payments:refund'],
      }),
      'admin',
    );

    expect(principal.permissions).toEqual(['users:read']);
    expect(principal.roles).toEqual(['admin']);
  });

  it('attaches the local worker verification state', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('customer', 'worker-pending', workerAccount({ worker: { verification: 'pending' } }));

    const principal = await auth.authenticate(customerToken('worker-pending'), 'customer');
    expect(principal.workerVerification).toBe('pending');
    expect(() => auth.requireVerifiedWorker(principal)).toThrowError(
      expect.objectContaining({ code: 'AUTH_WORKER_NOT_VERIFIED', status: 403 }),
    );
  });

  it('requires the worker role for verified-worker access', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('customer', 'customer-1', customerAccount());
    const principal = await auth.authenticate(customerToken('customer-1'), 'customer');
    expect(() => auth.requireVerifiedWorker(principal)).toThrowError(
      expect.objectContaining({ code: 'AUTH_WORKER_NOT_VERIFIED' }),
    );
  });

  it('accepts a verified worker', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('customer', 'worker-1', workerAccount());
    const principal = await auth.authenticate(customerToken('worker-1'), 'customer');
    expect(() => auth.requireVerifiedWorker(principal)).not.toThrow();
  });

  it('enforces admin permission checks against local permissions only', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('admin', 'admin-2', adminAccount({ adminPermissions: ['users:read'] }));
    const principal = await auth.authenticate(adminToken('admin-2'), 'admin');

    expect(() => auth.requirePermission(principal, 'users:read')).not.toThrow();
    expect(() => auth.requirePermission(principal, 'payments:refund')).toThrowError(
      expect.objectContaining({ code: 'AUTH_PERMISSION_REQUIRED', status: 403 }),
    );
  });

  it('checks ownership and allows only an explicit admin permission to bypass it', async () => {
    const { auth, lookup } = freshAuth();
    lookup.add('customer', 'owner', customerAccount({ userId: 'user-owner' }));
    const principal = await auth.authenticate(customerToken('owner'), 'customer');

    expect(() => auth.assertOwnership(principal, 'user-owner')).not.toThrow();
    expect(() => auth.assertOwnership(principal, 'user-other')).toThrowError(
      expect.objectContaining({ code: 'AUTH_OWNERSHIP_REQUIRED', status: 403 }),
    );

    lookup.add('admin', 'admin-3', adminAccount({ adminPermissions: ['jobs:read'] }));
    const admin = await auth.authenticate(adminToken('admin-3'), 'admin');
    expect(() =>
      auth.assertOwnership(admin, 'user-other', { adminPermission: 'jobs:read' }),
    ).not.toThrow();
    expect(() => auth.assertOwnership(admin, 'user-other')).toThrowError(
      expect.objectContaining({ code: 'AUTH_OWNERSHIP_REQUIRED' }),
    );
  });

  it('fails closed when no account directory is configured', async () => {
    const withoutLookup = new AuthService(env.tokenService);
    await expect(withoutLookup.authenticate(customerToken('anyone'), 'customer')).rejects.toMatchObject({
      code: 'AUTH_NOT_CONFIGURED',
      status: 503,
    });
  });
});
