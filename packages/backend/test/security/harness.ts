/**
 * Shared harness for the Round 6 adversarial suite.
 *
 * `@hs/backend` does not depend on `@hs/testing` (adding that dependency needs
 * the ROOT lease), so the synthetic identities are declared here as well. The
 * package-level copies in `packages/testing/src/security/` are the reusable
 * ones for other packages; these values must stay in sync with them.
 */
import {
  unsafeId,
  type AdminPermission,
  type Principal as DomainPrincipal,
  type UserId,
  type WorkerId,
} from '@hs/domain/src/index.js';
import type { Kysely, Transaction } from 'kysely';
import { expect } from 'vitest';

import { AppError } from '../../src/common/errors/app-error.js';
import type { DB } from '../../src/database/types.js';

export const IDS = {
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
  serviceA: '14141414-1414-4141-8141-141414141414',
  categoryA: '15151515-1515-4151-8151-151515151515',
  workerProfileA: '16161616-1616-4161-8161-161616161616',
  workerProfileB: '17171717-1717-4171-8171-171717171717',
  workerProfileUnverified: '18181818-1818-4181-8181-181818181818',
} as const;

export type Principal = DomainPrincipal;

export const customer = (userId: string): Principal => ({
  kind: 'customer',
  userId: unsafeId<UserId>(userId),
});
export const worker = (userId: string): Principal => ({
  kind: 'worker',
  userId: unsafeId<WorkerId>(userId),
});
export const admin = (...permissions: readonly string[]): Principal => ({
  kind: 'admin',
  userId: unsafeId<UserId>(IDS.adminOperator),
  permissions: permissions as readonly AdminPermission[],
});
export const system = (): Principal => ({ kind: 'system', reason: 'synthetic system sweep' });

/**
 * A repository stub with only the listed methods implemented; every other
 * method fails the test. Used for tests that must reach exactly one lookup
 * and no further.
 */
export function partialRepository<T extends object>(
  overrides: Partial<Record<keyof T, unknown>>,
  label = 'repository',
): T {
  const fallback = forbiddenRepository<T>(label);
  return new Proxy({} as T, {
    get(_target, property) {
      const override = overrides[property as keyof T];
      if (override !== undefined) return override;
      return Reflect.get(fallback, property);
    },
  });
}

/**
 * A repository stub that fails the test if the service touches it. Denial
 * tests use this to prove the authorization check runs *before* any data
 * access, rather than after it.
 */
export function forbiddenRepository<T extends object>(label = 'repository'): T {
  return new Proxy({} as T, {
    get(_target, property) {
      if (property === 'then') return undefined;
      return () => {
        throw new Error(`${label}.${String(property)} was reached before authorization`);
      };
    },
  });
}

export interface FakeTransactionRunner {
  readonly db: Kysely<DB>;
  /** Number of committed units of work, so a test can assert atomicity. */
  readonly transactions: () => number;
}

/**
 * Minimal Kysely stand-in: `withTransaction` only needs
 * `db.transaction().execute(work)`. The repository is fake, so the transaction
 * handle itself is never used.
 */
export function fakeDatabase(): FakeTransactionRunner {
  const trx = {} as Transaction<DB>;
  let transactions = 0;
  const db = {
    transaction: () => ({
      execute: async <T>(work: (transaction: Transaction<DB>) => Promise<T>): Promise<T> => {
        transactions += 1;
        return work(trx);
      },
    }),
  } as unknown as Kysely<DB>;
  return { db, transactions: () => transactions };
}

export interface RejectionExpectation {
  readonly codes?: readonly string[];
  readonly statuses?: readonly number[];
}

const UNSAFE_MESSAGE_PATTERN =
  /\b(select\s+[\s\S]*\s+from\s+\w|insert\s+into|update\s+\w+\s+set|delete\s+from|pg_|postgres|duplicate key value|null value in column|violates|password|bearer\s+[a-z0-9]{10,}|eyJ[a-z0-9_-]{8,}\.)/i;

/**
 * Asserts a call is rejected with a safe `AppError` and returns it. Also
 * enforces the serialization rule here so every denial test is a leak test.
 */
export async function expectRejected(
  call: Promise<unknown>,
  expectation: RejectionExpectation = {},
): Promise<AppError> {
  let settled = false;
  try {
    await call;
    settled = true;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    const appError = error as AppError;
    if (expectation.codes !== undefined) expect(expectation.codes).toContain(appError.code);
    if (expectation.statuses !== undefined) expect(expectation.statuses).toContain(appError.status);
    expect(appError.message).not.toMatch(UNSAFE_MESSAGE_PATTERN);
    expect(appError.message.length).toBeLessThanOrEqual(500);
    const details = (appError as unknown as { details?: unknown }).details;
    if (details !== undefined) {
      for (const value of Object.values(details as Record<string, unknown>)) {
        expect(String(value)).not.toMatch(UNSAFE_MESSAGE_PATTERN);
      }
    }
    return appError;
  }
  if (settled) throw new Error('expected the call to be rejected, but it resolved');
  throw new Error('unreachable');
}

/** Asserts the call resolves, so a positive control is proven possible. */
export async function expectAllowed<T>(call: Promise<T>): Promise<T> {
  return call;
}

/** Reads a numeric/string field without trusting the shape. */
export function field(record: unknown, key: string): unknown {
  if (typeof record !== 'object' || record === null) return undefined;
  return (record as Record<string, unknown>)[key];
}
