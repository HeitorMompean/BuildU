import { adminPrincipal, customerPrincipal, workerPrincipal } from '@hs/domain/src/index.js';
import { describe, expect, it } from 'vitest';
import type { Kysely, Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import type { CatalogRepository, ServiceRecord } from '../catalog/catalog.repository.js';
import { JobsService } from './jobs.service.js';
import type { JobInsert, JobRecord, JobUpdate, JobsRepository } from './jobs.repository.js';

const CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';
const WORKER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const JOB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SERVICE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function job(overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: JOB_ID,
    customerId: CUSTOMER_ID,
    serviceId: SERVICE_ID,
    status: 'open',
    description: 'Fix sink\n\nMy sink leaks badly under the cabinet.',
    requirements: { urgency: 'today' },
    addressLine: '1 Test Street\nFlat 2\nLondon\nSW1A 1AA',
    scheduleStart: new Date('2026-02-01T09:00:00.000Z'),
    scheduleEnd: new Date('2026-02-01T11:00:00.000Z'),
    currency: 'GBP',
    budgetMinor: '15000',
    version: 1,
    createdAt: new Date('2026-01-10T00:00:00.000Z'),
    updatedAt: new Date('2026-01-10T00:00:00.000Z'),
    latitude: 51.5007,
    longitude: -0.1246,
    quoteCount: 2,
    acceptedQuoteId: null,
    bookedWorkerUserId: null,
    ...overrides,
  };
}

const SERVICE: ServiceRecord = {
  id: SERVICE_ID,
  categoryId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  slug: 'leak-repair',
  name: 'Leak repair',
  description: 'Fix leaks',
  active: true,
  requirementSchemaVersion: 1,
  requirementSchema: {
    required: ['urgency'],
    properties: { urgency: { type: 'string' } },
    additionalProperties: false,
  },
};

class FakeCatalogRepository {
  async listCategories() {
    return [];
  }
  async listServices() {
    return [SERVICE];
  }
  async findService(id: string) {
    return id === SERVICE_ID ? SERVICE : null;
  }
  async findActiveService(id: string) {
    return this.findService(id);
  }
}

class FakeJobsRepository {
  record: JobRecord | null = job();
  inserted: JobInsert | null = null;
  history: Array<{ toStatus: string; reason: string | null }> = [];
  updates: JobUpdate[] = [];
  status: string | null = null;
  adminRows: JobRecord[] = [job()];

  async insert(_trx: unknown, input: JobInsert): Promise<string> {
    this.inserted = input;
    this.record = job({
      ...input,
      id: JOB_ID,
      status: 'open',
      version: 1,
      requirements: input.requirements,
      scheduleStart: new Date(input.scheduleStart),
      scheduleEnd: input.scheduleEnd ? new Date(input.scheduleEnd) : null,
      createdAt: new Date('2026-01-11T00:00:00.000Z'),
      updatedAt: new Date('2026-01-11T00:00:00.000Z'),
      quoteCount: 0,
      acceptedQuoteId: null,
      bookedWorkerUserId: null,
    });
    return JOB_ID;
  }

  async findById(): Promise<JobRecord | null> {
    return this.record;
  }

  async lockById() {
    return this.record
      ? {
          id: this.record.id,
          customerId: this.record.customerId,
          status: this.record.status,
          version: this.record.version,
        }
      : null;
  }

  async update(_trx: unknown, _id: string, expected: number, changes: JobUpdate): Promise<boolean> {
    if (!this.record || this.record.version !== expected) return false;
    this.updates.push(changes);
    this.record = {
      ...this.record,
      ...(changes.description !== undefined ? { description: changes.description } : {}),
      version: this.record.version + 1,
    };
    return true;
  }

  async setStatus(_trx: unknown, _id: string, expected: number, status: string): Promise<boolean> {
    if (!this.record || this.record.version !== expected) return false;
    this.status = status;
    this.record = { ...this.record, status, version: this.record.version + 1 };
    return true;
  }

  async appendHistory(_trx: unknown, entry: { toStatus: string; reason: string | null }) {
    this.history.push({ toStatus: entry.toStatus, reason: entry.reason });
  }

  async listForParticipant(): Promise<readonly JobRecord[]> {
    return this.record ? [this.record] : [];
  }

  async listForAdmin(): Promise<readonly JobRecord[]> {
    return this.adminRows;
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

function build(): { service: JobsService; repo: FakeJobsRepository } {
  const repo = new FakeJobsRepository();
  const catalog = new CatalogService(new FakeCatalogRepository() as unknown as CatalogRepository);
  const service = new JobsService(repo as unknown as JobsRepository, catalog, new AuditService(), fakeDb());
  return { service, repo };
}

const customer = customerPrincipal(CUSTOMER_ID as never);
const worker = workerPrincipal(WORKER_USER_ID as never);

const createBody = {
  serviceId: SERVICE_ID,
  title: 'Fix sink',
  description: 'My sink leaks badly under the cabinet.',
  schedule: {
    startAt: '2026-02-01T09:00:00.000Z',
    endAt: '2026-02-01T11:00:00.000Z',
    flexibility: 'fixed' as const,
  },
  location: {
    latitude: 51.5007,
    longitude: -0.1246,
    addressLine1: '1 Test Street',
    addressLine2: 'Flat 2',
    city: 'London',
    postcode: 'SW1A 1AA',
  },
  requirements: { urgency: 'today' },
};

describe('JobsService', () => {
  it('only lets a customer create a request', async () => {
    const { service } = build();
    await expect(service.createJob(worker, createBody)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects an unknown catalog service', async () => {
    const { service } = build();
    await expect(
      service.createJob(customer, { ...createBody, serviceId: OTHER_USER_ID }),
    ).rejects.toMatchObject({ code: 'SERVICE_NOT_FOUND' });
  });

  it('rejects requirements that do not match the catalog schema', async () => {
    const { service } = build();
    await expect(
      service.createJob(customer, { ...createBody, requirements: { urgency: 'today', extra: 'x' } }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUIREMENTS' });
  });

  it('stores the title and address reversibly and records the opening transition', async () => {
    const { service, repo } = build();
    const created = await service.createJob(customer, createBody);

    expect(repo.inserted?.description).toBe(
      'Fix sink\n\nMy sink leaks badly under the cabinet.',
    );
    expect(repo.inserted?.addressLine).toBe('1 Test Street\nFlat 2\nLondon\nSW1A 1AA');
    expect(repo.inserted?.currency).toBe('GBP');
    expect(repo.history).toEqual([{ toStatus: 'open', reason: null }]);
    expect(created).toMatchObject({
      id: JOB_ID,
      title: 'Fix sink',
      description: 'My sink leaks badly under the cabinet.',
      location: {
        latitude: 51.5007,
        longitude: -0.1246,
        addressLine1: '1 Test Street',
        addressLine2: 'Flat 2',
        city: 'London',
        postcode: 'SW1A 1AA',
        exact: true,
      },
      budget: null,
      quoteCount: 0,
    });
  });

  it('refuses an inverted schedule before writing', async () => {
    const { service } = build();
    await expect(
      service.createJob(customer, {
        ...createBody,
        schedule: { ...createBody.schedule, endAt: '2026-01-31T09:00:00.000Z' },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEDULE' });
  });

  it('never returns coordinates to an unmatched worker', async () => {
    const { service } = build();
    await expect(service.getJob(worker, JOB_ID)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('returns exact location to the owner', async () => {
    const { service } = build();
    const detail = await service.getJob(customer, JOB_ID);
    expect(detail.location).toMatchObject({ latitude: 51.5007, longitude: -0.1246, exact: true });
    expect(detail.quoteCount).toBe(2);
  });

  it('rejects a stale edit version', async () => {
    const { service } = build();
    await expect(
      service.updateJob(customer, JOB_ID, { version: 9, description: 'A new description of the leak.' }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
  });

  it('allows only the owner to edit and keeps the stored title', async () => {
    const { service, repo } = build();
    await expect(
      service.updateJob(workerPrincipal(CUSTOMER_ID as never), JOB_ID, {
        version: 1,
        description: 'Another description of the leak.',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await service.updateJob(customer, JOB_ID, {
      version: 1,
      description: 'Another description of the leak.',
    });
    expect(repo.updates[0]?.description).toBe('Fix sink\n\nAnother description of the leak.');
  });

  it('refuses to edit a booked job', async () => {
    const { service, repo } = build();
    repo.record = job({ status: 'booked', version: 3 });
    await expect(
      service.updateJob(customer, JOB_ID, { version: 3, description: 'A new description of the leak.' }),
    ).rejects.toMatchObject({ code: 'JOB_NOT_EDITABLE' });
  });

  it('refuses to cancel a terminal job', async () => {
    const { service, repo } = build();
    repo.record = job({ status: 'closed', version: 4 });
    await expect(
      service.cancelJob(customer, JOB_ID, { version: 4, reason: 'changed my mind' }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('cancels as the owner and records the reason in history', async () => {
    const { service, repo } = build();
    const cancelled = await service.cancelJob(customer, JOB_ID, {
      version: 1,
      reason: 'found another provider',
    });
    expect(cancelled.status).toBe('cancelled');
    expect(repo.history).toEqual([{ toStatus: 'cancelled', reason: 'found another provider' }]);
  });

  it('lets an operator cancel only with jobs:manage', async () => {
    const { service } = build();
    await expect(
      service.cancelJob(adminPrincipal(OTHER_USER_ID as never, ['jobs:read']), JOB_ID, {
        version: 1,
        reason: 'duplicate request',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const cancelled = await service.cancelJob(
      adminPrincipal(OTHER_USER_ID as never, ['jobs:manage']),
      JOB_ID,
      { version: 1, reason: 'duplicate request' },
    );
    expect(cancelled.status).toBe('cancelled');
  });

  it('gives operators a rounded area and no address', async () => {
    const { service } = build();
    await expect(
      service.adminListJobs(customerPrincipal(CUSTOMER_ID as never), {}),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const page = await service.adminListJobs(
      adminPrincipal(OTHER_USER_ID as never, ['jobs:read']),
      {},
    );
    expect(page.items[0]?.area).toEqual({ latitude: 51.5, longitude: -0.12 });
    expect(JSON.stringify(page.items[0])).not.toContain('Test Street');
  });

  it('pages own jobs and rejects a malformed cursor', async () => {
    const { service } = build();
    const page = await service.listMyJobs(customer, { limit: 10 });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
    await expect(service.listMyJobs(customer, { cursor: 'nope' })).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
  });
});
