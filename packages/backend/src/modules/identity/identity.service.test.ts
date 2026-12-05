import { customerPrincipal, adminPrincipal, systemPrincipal } from '@hs/domain/src/index.js';
import { describe, expect, it } from 'vitest';
import type { Kysely, Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { IdentityService } from './identity.service.js';
import {
  USER_VERSION,
  type AuditRecord,
  type ConsentRecord,
  type IdentityRepository,
  type UserRecord,
} from './identity.repository.js';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';

function user(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: CUSTOMER_ID,
    email: 'customer@example.test',
    phone: null,
    displayName: 'Customer',
    status: 'active',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    roles: ['customer'],
    ...overrides,
  };
}

class FakeRepository {
  record: UserRecord | null = user();
  consents: ConsentRecord[] = [];
  audits: AuditRecord[] = [];
  statusUpdates: string[] = [];

  async findById(): Promise<UserRecord | null> {
    return this.record;
  }

  async lockById(): Promise<UserRecord | null> {
    return this.record;
  }

  async updateProfile(_trx: unknown, _id: string, changes: { displayName?: string; phone?: string | null }) {
    this.record = {
      ...(this.record ?? user()),
      ...(changes.displayName !== undefined ? { displayName: changes.displayName } : {}),
      ...(changes.phone !== undefined ? { phone: changes.phone } : {}),
    };
    return this.record;
  }

  async updateStatus(_trx: unknown, _id: string, status: string) {
    this.statusUpdates.push(status);
    this.record = { ...(this.record ?? user()), status };
    return this.record;
  }

  async list(): Promise<readonly UserRecord[]> {
    return this.record ? [this.record] : [];
  }

  async upsertConsent(): Promise<ConsentRecord> {
    const consent: ConsentRecord = {
      id: '22222222-2222-4222-8222-222222222222',
      kind: 'privacy',
      version: '2026-01',
      grantedAt: new Date('2026-01-05T00:00:00.000Z'),
      revokedAt: null,
    };
    this.consents.push(consent);
    return consent;
  }

  async listAudit(): Promise<readonly AuditRecord[]> {
    return this.audits;
  }
}

function fakeDb(): Kysely<DB> {
  return {
    transaction: () => ({
      execute: async <T>(work: (trx: Transaction<DB>) => Promise<T>): Promise<T> =>
        work({} as Transaction<DB>),
    }),
  } as unknown as Kysely<DB>;
}

function build(): { service: IdentityService; repo: FakeRepository } {
  const repo = new FakeRepository();
  const service = new IdentityService(
    repo as unknown as IdentityRepository,
    new AuditService(),
    fakeDb(),
  );
  return { service, repo };
}

describe('IdentityService', () => {
  it('returns the caller account with the documented locale/timezone defaults', async () => {
    const { service } = build();
    const me = await service.getMe(customerPrincipal(CUSTOMER_ID as never));
    expect(me).toMatchObject({
      id: CUSTOMER_ID,
      locale: 'en-GB',
      timezone: 'Europe/London',
      status: 'active',
      roles: ['customer'],
      version: USER_VERSION,
    });
  });

  it('rejects a system principal on account routes', async () => {
    const { service } = build();
    await expect(service.getMe(systemPrincipal('scheduler'))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('rejects a stale version before writing', async () => {
    const { service } = build();
    await expect(
      service.updateMe(customerPrincipal(CUSTOMER_ID as never), { displayName: 'New', version: 9 }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
  });

  it('rejects a locale the schema cannot store instead of dropping it', async () => {
    const { service } = build();
    await expect(
      service.updateMe(customerPrincipal(CUSTOMER_ID as never), {
        locale: 'fr-FR',
        version: USER_VERSION,
      }),
    ).rejects.toMatchObject({ code: 'CONTRACT_STORAGE_GAP', status: 501 });
  });

  it('updates the display name and phone', async () => {
    const { service, repo } = build();
    const updated = await service.updateMe(customerPrincipal(CUSTOMER_ID as never), {
      displayName: 'Renamed',
      phone: '+447700900123',
      version: USER_VERSION,
    });
    expect(updated.displayName).toBe('Renamed');
    expect(updated.phone).toBe('+447700900123');
    expect(repo.record?.displayName).toBe('Renamed');
  });

  it('records consent and reports the current acceptance state', async () => {
    const { service } = build();
    const consent = await service.recordMyConsent(customerPrincipal(CUSTOMER_ID as never), {
      type: 'privacy',
      documentVersion: '2026-01',
      accepted: true,
    });
    expect(consent).toMatchObject({
      type: 'privacy',
      documentVersion: '2026-01',
      accepted: true,
    });
  });

  it('reports account deletion as unsupported while the schema lacks scheduling', async () => {
    const { service } = build();
    await expect(
      service.requestMyDeletion(customerPrincipal(CUSTOMER_ID as never)),
    ).rejects.toMatchObject({ code: 'CONTRACT_STORAGE_GAP', status: 501 });
  });

  it('enforces admin permissions on the user directory', async () => {
    const { service } = build();
    await expect(
      service.adminListUsers(customerPrincipal(CUSTOMER_ID as never), {}),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const page = await service.adminListUsers(
      adminPrincipal(CUSTOMER_ID as never, ['users:read']),
      {},
    );
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  it('refuses to write a status the database check constraint would reject', async () => {
    const { service } = build();
    await expect(
      service.adminUpdateUserStatus(adminPrincipal(CUSTOMER_ID as never, ['users:manage']), CUSTOMER_ID, {
        status: 'deletion_requested',
        reason: 'requested by user',
        version: USER_VERSION,
      }),
    ).rejects.toMatchObject({ code: 'CONTRACT_STORAGE_GAP' });
  });

  it('suspends an account after a version check', async () => {
    const { service, repo } = build();
    const updated = await service.adminUpdateUserStatus(
      adminPrincipal(CUSTOMER_ID as never, ['users:manage']),
      CUSTOMER_ID,
      { status: 'suspended', reason: 'policy breach', version: USER_VERSION },
    );
    expect(updated.status).toBe('suspended');
    expect(repo.statusUpdates).toEqual(['suspended']);
  });

  it('requires audit:read and flattens metadata to strings', async () => {
    const { service, repo } = build();
    repo.audits = [
      {
        id: '33333333-3333-4333-8333-333333333333',
        actorUserId: CUSTOMER_ID,
        action: 'admin.users.status_changed',
        targetType: 'user',
        targetId: CUSTOMER_ID,
        metadata: { from: 'active', count: 2 },
        requestId: 'req-1',
        createdAt: new Date('2026-01-06T00:00:00.000Z'),
      },
    ];
    await expect(
      service.adminListAudit(customerPrincipal(CUSTOMER_ID as never), {}),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const page = await service.adminListAudit(
      adminPrincipal(CUSTOMER_ID as never, ['audit:read']),
      {},
    );
    expect(page.items[0]?.metadata).toEqual({ from: 'active', count: '2' });
  });
});
