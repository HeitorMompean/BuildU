import { adminPrincipal, customerPrincipal, workerPrincipal } from '@hs/domain/src/index.js';
import { describe, expect, it } from 'vitest';
import type { Kysely, Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { WorkersService } from './workers.service.js';
import type { WorkerRecord, WorkersRepository } from './workers.repository.js';

const USER_ID = '77777777-7777-4777-8777-777777777777';
const WORKER_ID = '88888888-8888-4888-8888-888888888888';

function worker(overrides: Partial<WorkerRecord> = {}): WorkerRecord {
  return {
    id: WORKER_ID,
    userId: USER_ID,
    displayName: 'Worker',
    bio: null,
    verificationStatus: 'verified',
    rating: '4.50',
    ratingCount: 3,
    version: 2,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    skillIds: ['service-1'],
    serviceArea: { latitude: 51.5, longitude: -0.12, radiusMeters: 5000 },
    availability: [{ dayOfWeek: 1, startMinute: 540, endMinute: 1020 }],
    ...overrides,
  };
}

class FakeRepository {
  record: WorkerRecord | null = worker();
  skills: readonly string[] = [];
  area: unknown = null;
  windows: readonly unknown[] = [];
  verification: string | null = null;
  audits: unknown[] = [];

  async findByUserId(): Promise<WorkerRecord | null> {
    return this.record;
  }

  async findById(): Promise<WorkerRecord | null> {
    return this.record;
  }

  async lockByUserId() {
    return this.record ? { id: this.record.id, version: this.record.version } : null;
  }

  async updateProfile(_trx: unknown, _id: string, expected: number) {
    if (!this.record || this.record.version !== expected) return false;
    this.record = { ...this.record, version: this.record.version + 1 };
    return true;
  }

  async bumpVersion(_trx: unknown, _id: string, expected: number) {
    if (!this.record || this.record.version !== expected) return false;
    this.record = { ...this.record, version: this.record.version + 1 };
    return true;
  }

  async replaceSkills(_trx: unknown, _id: string, serviceIds: readonly string[]) {
    this.skills = serviceIds;
  }

  async replaceServiceArea(_trx: unknown, _id: string, area: unknown) {
    this.area = area;
  }

  async replaceAvailability(_trx: unknown, _id: string, windows: readonly unknown[]) {
    this.windows = windows;
  }

  async list() {
    return this.record ? [this.record] : [];
  }

  async updateVerificationStatus(_trx: unknown, _id: string, expected: number, status: string) {
    if (!this.record || this.record.version !== expected) return false;
    this.verification = status;
    this.record = { ...this.record, verificationStatus: status, version: expected + 1 };
    return true;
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

function build(): { service: WorkersService; repo: FakeRepository } {
  const repo = new FakeRepository();
  const service = new WorkersService(
    repo as unknown as WorkersRepository,
    new AuditService(),
    fakeDb(),
  );
  return { service, repo };
}

describe('WorkersService', () => {
  it('rejects a customer on worker self-service routes', async () => {
    const { service } = build();
    await expect(service.getMyWorkerProfile(customerPrincipal(USER_ID as never))).rejects.toMatchObject(
      { code: 'FORBIDDEN' },
    );
  });

  it('returns not found when the caller has no worker profile', async () => {
    const { service, repo } = build();
    repo.record = null;
    await expect(service.getMyWorkerProfile(workerPrincipal(USER_ID as never))).rejects.toMatchObject(
      { code: 'WORKER_PROFILE_NOT_FOUND' },
    );
  });

  it('maps the profile without inventing verification or rating data', async () => {
    const { service } = build();
    const profile = await service.getMyWorkerProfile(workerPrincipal(USER_ID as never));
    expect(profile).toMatchObject({
      id: WORKER_ID,
      verificationStatus: 'verified',
      ratingAverage: '4.50',
      ratingCount: 3,
      skillIds: ['service-1'],
      version: 2,
      serviceArea: { latitude: 51.5, longitude: -0.12, radiusMeters: 5000 },
    });
  });

  it('rejects a stale profile version', async () => {
    const { service } = build();
    await expect(
      service.replaceMyWorkerProfile(workerPrincipal(USER_ID as never), {
        displayName: 'New name',
        skillIds: [],
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
  });

  it('bumps the version and replaces skills in one transaction', async () => {
    const { service, repo } = build();
    const profile = await service.replaceMyWorkerProfile(workerPrincipal(USER_ID as never), {
      displayName: 'New name',
      skillIds: ['service-1', 'service-2', 'service-2'],
      version: 2,
    });
    expect(repo.skills).toEqual(['service-1', 'service-2']);
    expect(profile.version).toBe(3);
  });

  it('stores a service area for the authenticated worker', async () => {
    const { service, repo } = build();
    await service.replaceMyServiceArea(workerPrincipal(USER_ID as never), {
      serviceArea: { latitude: 51.51, longitude: -0.11, radiusMeters: 8000 },
      version: 2,
    });
    expect(repo.area).toEqual({ latitude: 51.51, longitude: -0.11, radiusMeters: 8000 });
  });

  it('rejects overlapping availability windows before writing', async () => {
    const { service } = build();
    await expect(
      service.replaceMyAvailability(workerPrincipal(USER_ID as never), {
        timezone: 'UTC',
        windows: [
          { dayOfWeek: 1, startMinute: 540, endMinute: 720 },
          { dayOfWeek: 1, startMinute: 600, endMinute: 900 },
        ],
        version: 2,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEDULE' });
  });

  it('rejects an inverted availability window', async () => {
    const { service } = build();
    await expect(
      service.replaceMyAvailability(workerPrincipal(USER_ID as never), {
        timezone: 'UTC',
        windows: [{ dayOfWeek: 2, startMinute: 900, endMinute: 600 }],
        version: 2,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEDULE' });
  });

  it('refuses a timezone the schema cannot store', async () => {
    const { service } = build();
    await expect(
      service.replaceMyAvailability(workerPrincipal(USER_ID as never), {
        timezone: 'Europe/London',
        windows: [],
        version: 2,
      }),
    ).rejects.toMatchObject({ code: 'CONTRACT_STORAGE_GAP', status: 501 });
  });

  it('rejects a verification decision the current state forbids', async () => {
    const { service, repo } = build();
    repo.record = worker({ verificationStatus: 'unsubmitted' });
    await expect(
      service.adminDecideWorkerVerification(
        adminPrincipal(USER_ID as never, ['workers:verify']),
        WORKER_ID,
        { decision: 'suspend', reason: 'policy breach', version: 2 },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('verifies a pending worker and requires the verify permission', async () => {
    const { service, repo } = build();
    repo.record = worker({ verificationStatus: 'pending' });
    await expect(
      service.adminDecideWorkerVerification(
        adminPrincipal(USER_ID as never, ['workers:read']),
        WORKER_ID,
        { decision: 'verify', reason: 'documents checked', version: 2 },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const updated = await service.adminDecideWorkerVerification(
      adminPrincipal(USER_ID as never, ['workers:verify']),
      WORKER_ID,
      { decision: 'verify', reason: 'documents checked', version: 2 },
    );
    expect(repo.verification).toBe('verified');
    expect(updated.version).toBe(3);
  });
});
