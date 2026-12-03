import type { Principal } from './roles.js';

/**
 * Administrative permissions from the data/API specification §6.
 *
 * Permissions are server-side records. The domain checks them; it never reads
 * a role name as a substitute for the specific permission an action requires.
 */
export const ADMIN_PERMISSIONS = [
  'users:read',
  'users:manage',
  'workers:read',
  'workers:verify',
  'jobs:read',
  'jobs:manage',
  'media:read',
  'media:moderate',
  'reviews:moderate',
  'disputes:read',
  'disputes:resolve',
  'payments:read',
  'payments:reconcile',
  'payments:refund',
  'payouts:read',
  'payouts:approve',
  'payouts:settle',
  'audit:read',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === 'string' && (ADMIN_PERMISSIONS as readonly string[]).includes(value);
}

/** System principals hold no permissions; they are trusted only by call site. */
export function hasPermission(principal: Principal, permission: AdminPermission): boolean {
  return principal.kind === 'admin' && principal.permissions.includes(permission);
}

/** Any one of the listed permissions is sufficient. */
export function hasAnyPermission(
  principal: Principal,
  permissions: readonly AdminPermission[],
): boolean {
  return permissions.some((permission) => hasPermission(principal, permission));
}
