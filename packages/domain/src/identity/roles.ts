import type { UserId, WorkerId } from '../common/ids.js';
import type { AdminPermission } from './permissions.js';

/**
 * Roles and principals.
 *
 * A principal is derived from a verified access token plus local records; the
 * domain never trusts a client-supplied role or permission. `system` is only
 * used by trusted background orchestration (expiry, supersede, payment
 * reconciliation hand-off), never by an HTTP caller.
 */
export const ROLES = ['customer', 'worker', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export interface CustomerPrincipal {
  readonly kind: 'customer';
  readonly userId: UserId;
}

export interface WorkerPrincipal {
  readonly kind: 'worker';
  readonly userId: WorkerId;
}

export interface AdminPrincipal {
  readonly kind: 'admin';
  readonly userId: UserId;
  readonly permissions: readonly AdminPermission[];
}

export interface SystemPrincipal {
  readonly kind: 'system';
  readonly reason: string;
}

export type Principal = CustomerPrincipal | WorkerPrincipal | AdminPrincipal | SystemPrincipal;

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function customerPrincipal(userId: UserId): CustomerPrincipal {
  return { kind: 'customer', userId };
}

export function workerPrincipal(userId: WorkerId): WorkerPrincipal {
  return { kind: 'worker', userId };
}

export function adminPrincipal(userId: UserId, permissions: readonly AdminPermission[]): AdminPrincipal {
  return { kind: 'admin', userId, permissions };
}

export function systemPrincipal(reason: string): SystemPrincipal {
  return { kind: 'system', reason };
}

export function isSystem(principal: Principal): principal is SystemPrincipal {
  return principal.kind === 'system';
}

export function isAdmin(principal: Principal): principal is AdminPrincipal {
  return principal.kind === 'admin';
}

export function isCustomer(principal: Principal): principal is CustomerPrincipal {
  return principal.kind === 'customer';
}

export function isWorker(principal: Principal): principal is WorkerPrincipal {
  return principal.kind === 'worker';
}
