import { describe, expect, it } from 'vitest';
import type { AdminSession } from '../src/server/auth.js';
import {
  PermissionError,
  hasPermission,
  permissionsForGroups,
  requirePermission,
} from '../src/server/permissions.js';

const ADMIN_ISSUER = 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_ADMIN';

function session(groups: string[], issuer = ADMIN_ISSUER): AdminSession {
  return {
    sub: 'sub',
    email: null,
    name: null,
    groups,
    issuer,
    expiresAt: Date.now() + 60_000,
    accessToken: 'token',
  };
}

describe('local admin permissions', () => {
  it('grants the full set only to the admin group in the admin pool', () => {
    const permissions = permissionsForGroups(['admin'], { adminPool: true });
    expect(permissions).toContain('users:suspend');
    expect(permissions).toContain('operations:configure');
  });

  it('never derives permissions from claims when the pool is not the admin pool', () => {
    expect(permissionsForGroups(['admin'], { adminPool: false })).toEqual([]);
    expect(hasPermission(session(['admin'], 'https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_CUSTOMER'), 'users:read', ADMIN_ISSUER)).toBe(false);
  });

  it('limits operations and support groups to their fixed read sets', () => {
    const operations = permissionsForGroups(['operations'], { adminPool: true });
    expect(operations).toContain('jobs:read');
    expect(operations).not.toContain('payments:read');

    const support = permissionsForGroups(['support'], { adminPool: true });
    expect(support).toContain('users:read');
    expect(support).not.toContain('audit:read');
  });

  it('grants nothing to an unknown group and enforces required permissions', () => {
    expect(permissionsForGroups(['unknown'], { adminPool: true })).toEqual([]);
    expect(() => requirePermission(session(['support']), 'users:suspend', ADMIN_ISSUER)).toThrow(
      PermissionError,
    );
    expect(() => requirePermission(session(['admin']), 'users:suspend', ADMIN_ISSUER)).not.toThrow();
  });
});
