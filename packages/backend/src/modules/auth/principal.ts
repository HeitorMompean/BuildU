// R03-C: authenticated principal and the local account record it is built from.
//
// Token claims prove *identity* only. Roles, admin permissions, worker
// verification, and account status always come from the local account record
// (docs/architecture/system-architecture.md §8); a client or token can never
// grant them.
import type { CognitoPoolKind } from '../../providers/cognito/cognito-token.service.js';

export type LocalRole = 'customer' | 'worker' | 'admin';

export type AccountStatus = 'active' | 'suspended' | 'deleted';

export type WorkerVerificationState =
  | 'unsubmitted'
  | 'pending'
  | 'verified'
  | 'rejected'
  | 'suspended';

/** Admin permissions from docs/architecture/data-and-api-spec.md §6. */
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

export interface WorkerState {
  readonly verification: WorkerVerificationState;
}

/** Local record looked up by verified Cognito subject (identity module owns it). */
export interface LocalAccount {
  readonly userId: string;
  readonly roles: readonly LocalRole[];
  readonly status: AccountStatus;
  readonly adminPermissions?: readonly string[];
  readonly worker?: WorkerState;
}

export interface AccountLookupInput {
  readonly subject: string;
  readonly pool: CognitoPoolKind;
}

export interface AccountLookup {
  /** Returns suspended/deleted accounts too, so guards can return 403 rather than 401. */
  findAccount(input: AccountLookupInput): Promise<LocalAccount | null>;
}

/** DI token; the identity module supplies the real implementation in a later round. */
export const ACCOUNT_LOOKUP = Symbol('ACCOUNT_LOOKUP');

export interface PrincipalTokenInfo {
  readonly clientId: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
}

export interface AuthenticatedPrincipal {
  /** Stable Cognito subject; never used as a local user id. */
  readonly subject: string;
  readonly pool: CognitoPoolKind;
  /** Local user id resolved from the account record. */
  readonly userId: string;
  readonly roles: readonly LocalRole[];
  /** Empty unless this is an admin principal with locally granted permissions. */
  readonly permissions: readonly string[];
  readonly token: PrincipalTokenInfo;
  readonly workerVerification?: WorkerVerificationState;
}

export function isAdminPrincipal(principal: AuthenticatedPrincipal): boolean {
  return principal.pool === 'admin' && principal.roles.includes('admin');
}

export function hasPermission(
  principal: AuthenticatedPrincipal,
  permission: string,
): boolean {
  return isAdminPrincipal(principal) && principal.permissions.includes(permission);
}

export function hasAnyPermission(
  principal: AuthenticatedPrincipal,
  permissions: readonly string[],
): boolean {
  return permissions.some((permission) => hasPermission(principal, permission));
}
