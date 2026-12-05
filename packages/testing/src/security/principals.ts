/**
 * Synthetic principals and attackers for adversarial tests.
 *
 * These are structural shapes only. `@hs/testing` must not depend on
 * `@hs/backend` or `@hs/domain` (that would add a dependency and a cycle), so
 * the shapes mirror the domain's `Principal` union and are cast by the caller.
 * Every identifier is synthetic; never seed real customer data.
 */

export const SECURITY_IDS = {
  customerA: '11111111-1111-4111-8111-111111111111',
  customerB: '22222222-2222-4222-8222-222222222222',
  workerAUser: '33333333-3333-4333-8333-333333333333',
  workerBUser: '44444444-4444-4444-8444-444444444444',
  unverifiedWorkerUser: '55555555-5555-4555-8555-555555555555',
  suspendedWorkerUser: '66666666-6666-4666-8666-666666666666',
  adminReadOnly: '77777777-7777-4777-8777-777777777777',
  adminOperator: '88888888-8888-4888-8888-888888888888',
  adminNoPermissions: '99999999-9999-4999-8999-999999999999',
  jobA: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  jobB: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  opportunityA: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  quoteA: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  quoteB: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  bookingA: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  mediaA: '12121212-1212-4121-8121-121212121212',
  disputeA: '13131313-1313-4131-8131-131313131313',
} as const;

export type SyntheticKind = 'customer' | 'worker' | 'admin' | 'system';

export type SyntheticVerification =
  | 'verified'
  | 'pending'
  | 'unsubmitted'
  | 'rejected'
  | 'suspended';

export interface SyntheticActor {
  /** Stable name used in test titles and the attack matrix. */
  readonly key: string;
  readonly kind: SyntheticKind;
  readonly userId: string;
  /** Admin permissions; ignored for other kinds. */
  readonly permissions: readonly string[];
  /** Worker-profile state; ignored for other kinds. */
  readonly verification: SyntheticVerification;
  /** Local account state, which is separate from worker verification. */
  readonly accountStatus: 'active' | 'suspended';
}

/** Principal union matching the domain contract without importing it. */
export type SyntheticPrincipal =
  | { readonly kind: 'customer'; readonly userId: string }
  | { readonly kind: 'worker'; readonly userId: string }
  | { readonly kind: 'admin'; readonly userId: string; readonly permissions: readonly string[] }
  | { readonly kind: 'system'; readonly reason: string };

const actor = (
  key: string,
  kind: SyntheticKind,
  userId: string,
  options: {
    permissions?: readonly string[];
    verification?: SyntheticVerification;
    accountStatus?: 'active' | 'suspended';
  } = {},
): SyntheticActor => ({
  key,
  kind,
  userId,
  permissions: options.permissions ?? [],
  verification: options.verification ?? 'verified',
  accountStatus: options.accountStatus ?? 'active',
});

export const CUSTOMER_A = actor('customer-a', 'customer', SECURITY_IDS.customerA);
export const CUSTOMER_B = actor('customer-b', 'customer', SECURITY_IDS.customerB);
export const WORKER_A = actor('worker-a', 'worker', SECURITY_IDS.workerAUser);
export const WORKER_B = actor('worker-b', 'worker', SECURITY_IDS.workerBUser);
export const UNVERIFIED_WORKER = actor(
  'worker-unverified',
  'worker',
  SECURITY_IDS.unverifiedWorkerUser,
  { verification: 'pending' },
);
export const SUSPENDED_WORKER = actor(
  'worker-suspended',
  'worker',
  SECURITY_IDS.suspendedWorkerUser,
  { verification: 'suspended', accountStatus: 'suspended' },
);
export const ADMIN_READ_ONLY = actor('admin-read-only', 'admin', SECURITY_IDS.adminReadOnly, {
  permissions: ['users:read', 'workers:read', 'jobs:read', 'media:read'],
});
export const ADMIN_OPERATOR = actor('admin-operator', 'admin', SECURITY_IDS.adminOperator, {
  permissions: [
    'users:read',
    'users:manage',
    'workers:read',
    'workers:manage',
    'jobs:read',
    'jobs:manage',
    'media:read',
    'media:moderate',
  ],
});
export const ADMIN_NO_PERMISSIONS = actor(
  'admin-no-permissions',
  'admin',
  SECURITY_IDS.adminNoPermissions,
);
export const SYSTEM = actor('system', 'system', '00000000-0000-4000-8000-000000000000');

/** Every actor that could plausibly be aimed at a participant surface. */
export const ATTACKERS: readonly SyntheticActor[] = [
  CUSTOMER_A,
  CUSTOMER_B,
  WORKER_A,
  WORKER_B,
  UNVERIFIED_WORKER,
  SUSPENDED_WORKER,
  ADMIN_READ_ONLY,
  ADMIN_OPERATOR,
  ADMIN_NO_PERMISSIONS,
  SYSTEM,
];

/** Actor that is not authenticated at all; tests pass `undefined` instead. */
export const ANONYMOUS_KEY = 'anonymous';

/**
 * Converts a synthetic actor into the domain principal shape. `system` gets a
 * reason so a test cannot accidentally pass a bare `{kind:'system'}` that the
 * service would accept as trusted orchestration.
 */
export function principalFor(actorValue: SyntheticActor): SyntheticPrincipal {
  switch (actorValue.kind) {
    case 'customer':
      return { kind: 'customer', userId: actorValue.userId };
    case 'worker':
      return { kind: 'worker', userId: actorValue.userId };
    case 'admin':
      return { kind: 'admin', userId: actorValue.userId, permissions: actorValue.permissions };
    case 'system':
      return { kind: 'system', reason: `synthetic attacker ${actorValue.key}` };
  }
}

export function adminWithPermissions(...permissions: readonly string[]): SyntheticPrincipal {
  return { kind: 'admin', userId: SECURITY_IDS.adminOperator, permissions };
}

export function actorByKey(key: string): SyntheticActor {
  const found = [...ATTACKERS].find((entry) => entry.key === key);
  if (!found) throw new Error(`unknown synthetic actor: ${key}`);
  return found;
}
