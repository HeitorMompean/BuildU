// R03-C test support: in-memory local account directory.
import type {
  AccountLookup,
  AccountLookupInput,
  LocalAccount,
} from '../../../src/modules/auth/principal.js';

export class FakeAccountLookup implements AccountLookup {
  private readonly accounts = new Map<string, LocalAccount>();

  add(pool: AccountLookupInput['pool'], subject: string, account: LocalAccount): this {
    this.accounts.set(`${pool}:${subject}`, account);
    return this;
  }

  async findAccount(input: AccountLookupInput): Promise<LocalAccount | null> {
    return this.accounts.get(`${input.pool}:${input.subject}`) ?? null;
  }
}

export const customerAccount = (
  overrides: Partial<LocalAccount> = {},
): LocalAccount => ({
  userId: 'user-customer-1',
  roles: ['customer'],
  status: 'active',
  ...overrides,
});

export const workerAccount = (
  overrides: Partial<LocalAccount> = {},
): LocalAccount => ({
  userId: 'user-worker-1',
  roles: ['worker'],
  status: 'active',
  worker: { verification: 'verified' },
  ...overrides,
});

export const adminAccount = (
  overrides: Partial<LocalAccount> = {},
): LocalAccount => ({
  userId: 'user-admin-1',
  roles: ['admin'],
  status: 'active',
  adminPermissions: ['users:read'],
  ...overrides,
});
