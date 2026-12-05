import type { AdminSession } from './auth';

export const ADMIN_PERMISSIONS = [
  'users:read',
  'users:suspend',
  'workers:read',
  'workers:verify',
  'jobs:read',
  'quotes:read',
  'bookings:read',
  'media:read',
  'media:remove',
  'reviews:read',
  'reviews:moderate',
  'disputes:read',
  'disputes:resolve',
  'payments:read',
  'payouts:read',
  'audit:read',
  'operations:read',
  'operations:configure',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const READ_ONLY = ADMIN_PERMISSIONS.filter((permission) => permission.endsWith(':read'));

/**
 * Local role-to-permission map. It is deliberately not derived from arbitrary
 * token claims: a group only selects one of these fixed sets, and the session
 * must already be from the configured admin pool.
 */
const ROLE_PERMISSIONS: Readonly<Record<string, readonly AdminPermission[]>> = {
  admin: ADMIN_PERMISSIONS,
  operations: READ_ONLY.filter(
    (permission) => !permission.startsWith('payments') && !permission.startsWith('payouts'),
  ),
  support: READ_ONLY.filter(
    (permission) =>
      permission.startsWith('users') ||
      permission.startsWith('jobs') ||
      permission.startsWith('bookings') ||
      permission.startsWith('disputes'),
  ),
};

export function permissionsForGroups(
  groups: readonly string[],
  options: { readonly adminPool: boolean },
): AdminPermission[] {
  if (!options.adminPool) return [];
  const granted = new Set<AdminPermission>();
  for (const group of groups) {
    for (const permission of ROLE_PERMISSIONS[group] ?? []) granted.add(permission);
  }
  return [...granted].sort();
}

export function isAdminPoolSession(session: AdminSession, adminIssuer: string): boolean {
  return session.issuer === adminIssuer;
}

export function hasPermission(
  session: AdminSession,
  permission: AdminPermission,
  adminIssuer: string,
): boolean {
  return permissionsForGroups(session.groups, {
    adminPool: isAdminPoolSession(session, adminIssuer),
  }).includes(permission);
}

export class PermissionError extends Error {
  constructor(readonly permission: AdminPermission) {
    super(`missing permission: ${permission}`);
    this.name = 'PermissionError';
  }
}

export function requirePermission(
  session: AdminSession,
  permission: AdminPermission,
  adminIssuer: string,
): void {
  if (!hasPermission(session, permission, adminIssuer)) throw new PermissionError(permission);
}
