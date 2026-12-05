import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import {
  adminPrincipal,
  customerPrincipal,
  systemPrincipal,
  workerPrincipal,
  type Principal,
} from '@hs/domain/src/index.js';
import type { Kysely, Transaction } from 'kysely';
import { describe, expect, it } from 'vitest';

import type { DB } from '../../database/types.js';
import { InMemoryStorage } from '../../providers/storage/in-memory-storage.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  AdminMediaFilter,
  DisputeAccessRecord,
  JobAccessRecord,
  MediaInsert,
  MediaRecord,
  MediaRepository,
} from './media.repository.js';
import { MediaService } from './media.service.js';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const WORKER_USER_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_ID = '44444444-4444-4444-8444-444444444444';
const JOB_ID = '55555555-5555-4555-8555-555555555555';
const DISPUTE_ID = '66666666-6666-4666-8666-666666666666';

const START = new Date('2026-06-01T12:00:00.000Z');

// --- minimal valid PNG ----------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function buildPng(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.from([0, 1, 2, 3, 4, 5, 6, 0, 7, 8, 9, 10, 11, 12]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

// --- fakes ----------------------------------------------------------------

class FakeMediaRepository {
  readonly assets = new Map<string, MediaRecord>();
  readonly jobs = new Map<string, JobAccessRecord>();
  readonly disputes = new Map<string, DisputeAccessRecord>();
  readonly workerUsers = new Set<string>();
  readonly inserts: MediaInsert[] = [];

  async insert(_trx: unknown, input: MediaInsert): Promise<MediaRecord> {
    this.inserts.push(input);
    const record: MediaRecord = {
      id: input.id,
      ownerUserId: input.ownerUserId,
      purpose: input.purpose,
      status: 'quarantine',
      objectKey: input.objectKey,
      contentType: input.contentType,
      byteSize: input.byteSize,
      checksumSha256: input.checksumSha256,
      readyAt: null,
      deletedAt: null,
      createdAt: START,
      updatedAt: START,
    };
    this.assets.set(record.id, record);
    return record;
  }

  async findById(id: string): Promise<MediaRecord | null> {
    return this.assets.get(id) ?? null;
  }

  async lockById(_trx: unknown, id: string): Promise<MediaRecord | null> {
    return this.assets.get(id) ?? null;
  }

  private update(id: string, changes: Partial<MediaRecord>): boolean {
    const record = this.assets.get(id);
    if (!record) return false;
    this.assets.set(id, { ...record, ...changes });
    return true;
  }

  async markProcessing(_trx: unknown, id: string): Promise<boolean> {
    const record = this.assets.get(id);
    if (!record || record.status !== 'quarantine') return false;
    return this.update(id, { status: 'processing' });
  }

  async markReady(
    _trx: unknown,
    id: string,
    details: { byteSize: number; checksumSha256: string },
  ): Promise<boolean> {
    const record = this.assets.get(id);
    if (!record || record.status === 'deleted') return false;
    return this.update(id, {
      status: 'ready',
      readyAt: START,
      byteSize: details.byteSize,
      checksumSha256: details.checksumSha256,
    });
  }

  async markRejected(_trx: unknown, id: string): Promise<boolean> {
    return this.update(id, { status: 'rejected', readyAt: null });
  }

  async markDeleted(_trx: unknown, id: string): Promise<boolean> {
    return this.update(id, { status: 'deleted', deletedAt: START });
  }

  async listForAdmin(filter: AdminMediaFilter): Promise<readonly MediaRecord[]> {
    return [...this.assets.values()]
      .filter((asset) => filter.status === undefined || asset.status === filter.status)
      .filter((asset) => filter.purpose === undefined || asset.purpose === filter.purpose)
      .slice(0, filter.limit);
  }

  async findJobAccess(jobId: string): Promise<JobAccessRecord | null> {
    return this.jobs.get(jobId) ?? null;
  }

  async workerProfileExistsForUser(userId: string): Promise<boolean> {
    return this.workerUsers.has(userId);
  }

  async findDisputeAccess(disputeId: string): Promise<DisputeAccessRecord | null> {
    return this.disputes.get(disputeId) ?? null;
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

interface Harness {
  readonly service: MediaService;
  readonly repo: FakeMediaRepository;
  readonly storage: InMemoryStorage;
  readonly events: unknown[];
  advance(seconds: number): void;
}

function build(): Harness {
  const repo = new FakeMediaRepository();
  let now = START;
  const clock = () => now;
  const storage = new InMemoryStorage(clock);
  const events: unknown[] = [];
  const audit = {
    record: async (event: unknown) => {
      events.push(event);
    },
  } as unknown as AuditService;
  const service = new MediaService(
    repo as unknown as MediaRepository,
    storage,
    audit,
    fakeDb(),
    clock,
  );
  return {
    service,
    repo,
    storage,
    events,
    advance: (seconds: number) => {
      now = new Date(now.getTime() + seconds * 1000);
    },
  };
}

const customer = customerPrincipal(CUSTOMER_ID as never);
const otherCustomer = customerPrincipal(OTHER_CUSTOMER_ID as never);
const worker = workerPrincipal(WORKER_USER_ID as never);
const admin = adminPrincipal(ADMIN_ID as never, ['media:read', 'media:moderate']);
const readOnlyAdmin = adminPrincipal(ADMIN_ID as never, ['media:read']);

const uploadBody = () => {
  const bytes = buildPng();
  return {
    contentType: 'image/png' as const,
    byteSize: bytes.byteLength,
    checksumSha256: sha256(bytes),
    purpose: 'job_photo' as const,
  };
};

async function reserve(harness: Harness, actor: Principal = customer) {
  const bytes = buildPng();
  const body = {
    contentType: 'image/png' as const,
    byteSize: bytes.byteLength,
    checksumSha256: sha256(bytes),
    purpose: 'job_photo' as const,
  };
  const ticket = await harness.service.createUpload(actor, body);
  const record = harness.repo.assets.get(ticket.mediaId);
  if (!record) throw new Error('asset was not inserted');
  return { ticket, record, bytes, body };
}

// --- tests ----------------------------------------------------------------

describe('MediaService upload authorization', () => {
  it('allows a customer and a worker to reserve an upload', async () => {
    const harness = build();
    await expect(harness.service.createUpload(customer, uploadBody())).resolves.toMatchObject({
      requiredHeaders: {
        'Content-Type': 'image/png',
        'Content-Length': String(uploadBody().byteSize),
      },
    });
    await expect(harness.service.createUpload(worker, uploadBody())).resolves.toBeTruthy();
  });

  it('refuses admins and system principals on the participant upload route', async () => {
    const harness = build();
    await expect(harness.service.createUpload(admin, uploadBody())).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      harness.service.createUpload(systemPrincipal('test'), uploadBody()),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects an invalid byte size, checksum or content type defensively', async () => {
    const harness = build();
    const body = uploadBody();
    await expect(
      harness.service.createUpload(customer, { ...body, byteSize: 0 }),
    ).rejects.toMatchObject({ code: 'INVALID_BYTE_SIZE' });
    await expect(
      harness.service.createUpload(customer, { ...body, byteSize: 11 * 1024 * 1024 }),
    ).rejects.toMatchObject({ code: 'INVALID_BYTE_SIZE' });
    await expect(
      harness.service.createUpload(customer, { ...body, checksumSha256: 'nope' }),
    ).rejects.toMatchObject({ code: 'INVALID_CHECKSUM' });
    await expect(
      harness.service.createUpload(customer, {
        ...body,
        contentType: 'image/gif' as never,
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT_TYPE' });
  });

  it('issues an expiring, constrained upload ticket for a server-chosen key', async () => {
    const harness = build();
    const { ticket, record } = await reserve(harness);
    expect(ticket.expiresAt).toBe('2026-06-01T12:10:00.000Z');
    expect(ticket.uploadUrl).toContain('signature=');
    expect(ticket.uploadUrl).not.toContain(record.ownerUserId);
    expect(record.objectKey.startsWith(`quarantine/${record.id}/`)).toBe(true);
    expect(record.status).toBe('quarantine');
  });

  it('generates unpredictable, distinct object keys', async () => {
    const harness = build();
    const first = await reserve(harness);
    const second = await reserve(harness);
    expect(first.record.objectKey).not.toBe(second.record.objectKey);

    const token = first.record.objectKey.split('/')[2] ?? '';
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.record.objectKey).not.toContain('image');
    expect(first.record.objectKey).not.toContain(CUSTOMER_ID);

    for (let index = 0; index < 10; index += 1) {
      const next = await reserve(harness);
      expect(next.record.objectKey).not.toBe(first.record.objectKey);
    }
  });

  it('reports storage outages without creating a usable ticket', async () => {
    const harness = build();
    harness.storage.failing = true;
    await expect(harness.service.createUpload(customer, uploadBody())).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
      status: 503,
    });
  });
});

describe('MediaService completion and processing', () => {
  it('processes a valid image once and is idempotent on repeat', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');

    const first = await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });
    expect(first.status).toBe('ready');
    expect(first.readyAt).not.toBeNull();
    expect(first.checksumSha256).toBe(sha256(buildPng()));
    const stored = harness.storage.peek(record.objectKey)?.bytes;
    expect(stored).toBeDefined();
    expect(Buffer.from(stored!).equals(buildPng())).toBe(true);

    const second = await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });
    expect(second.status).toBe('ready');
    expect(second.version).toBe(1);
  });

  it('rejects a cross-user completion as not found', async () => {
    const harness = build();
    const { ticket } = await reserve(harness);
    await expect(
      harness.service.completeUpload(otherCustomer, ticket.mediaId, { version: 1 }),
    ).rejects.toMatchObject({ code: 'MEDIA_NOT_FOUND', status: 404 });
  });

  it('rejects an expired upload window and closes the object', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    harness.advance(901);

    await expect(
      harness.service.completeUpload(customer, ticket.mediaId, { version: 1 }),
    ).rejects.toMatchObject({ code: 'UPLOAD_EXPIRED', status: 409 });
    expect(harness.repo.assets.get(ticket.mediaId)?.status).toBe('rejected');
    expect(await harness.storage.getObject(record.objectKey)).toBeNull();
  });

  it('rejects a byte-length mismatch before processing', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, Buffer.concat([bytes, Buffer.from([0])]), 'image/png');

    await expect(
      harness.service.completeUpload(customer, ticket.mediaId, { version: 1 }),
    ).rejects.toMatchObject({ code: 'UPLOAD_SIZE_MISMATCH' });
    expect(harness.repo.assets.get(ticket.mediaId)?.status).toBe('rejected');
  });

  it('rejects a checksum mismatch', async () => {
    const harness = build();
    const bytes = buildPng();
    const body = {
      contentType: 'image/png' as const,
      byteSize: bytes.byteLength,
      checksumSha256: 'a'.repeat(64),
      purpose: 'job_photo' as const,
    };
    const ticket = await harness.service.createUpload(customer, body);
    const record = harness.repo.assets.get(ticket.mediaId);
    await harness.storage.putObject(record!.objectKey, bytes, 'image/png');

    await expect(
      harness.service.completeUpload(customer, ticket.mediaId, { version: 1 }),
    ).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH', status: 422 });
    expect(harness.repo.assets.get(ticket.mediaId)?.status).toBe('rejected');
  });

  it('rejects spoofed content type bytes', async () => {
    const harness = build();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]);
    const body = {
      contentType: 'image/png' as const,
      byteSize: jpeg.byteLength,
      checksumSha256: sha256(jpeg),
      purpose: 'job_photo' as const,
    };
    const ticket = await harness.service.createUpload(customer, body);
    const record = harness.repo.assets.get(ticket.mediaId);
    await harness.storage.putObject(record!.objectKey, jpeg, 'image/png');

    await expect(
      harness.service.completeUpload(customer, ticket.mediaId, { version: 1 }),
    ).rejects.toMatchObject({ code: 'SPOOFED_CONTENT_TYPE', status: 422 });
    expect(harness.repo.assets.get(ticket.mediaId)?.status).toBe('rejected');
    expect(await harness.storage.getObject(record!.objectKey)).toBeNull();
  });

  it('rejects a stale contract version', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await expect(
      harness.service.completeUpload(customer, ticket.mediaId, { version: 2 }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
  });

  it('reports a missing object instead of marking it ready', async () => {
    const harness = build();
    const { ticket } = await reserve(harness);
    await expect(
      harness.service.completeUpload(customer, ticket.mediaId, { version: 1 }),
    ).rejects.toMatchObject({ code: 'UPLOAD_NOT_FOUND' });
    expect(harness.repo.assets.get(ticket.mediaId)?.status).toBe('rejected');
  });

  it('exposes the worker processing seam', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');

    const outcome = await harness.service.processUploadedAsset(ticket.mediaId);
    expect(outcome).toEqual({ mediaId: ticket.mediaId, status: 'ready' });
    expect(await harness.service.processUploadedAsset(ticket.mediaId)).toEqual({
      mediaId: ticket.mediaId,
      status: 'ready',
    });
    expect(await harness.service.processUploadedAsset('00000000-0000-4000-8000-000000000000')).toEqual(
      { mediaId: '00000000-0000-4000-8000-000000000000', status: 'missing' },
    );
  });
});

describe('MediaService downloads', () => {
  it('refuses downloads until the asset is ready', async () => {
    const harness = build();
    const { ticket } = await reserve(harness);
    await expect(harness.service.getDownload(customer, ticket.mediaId)).rejects.toMatchObject({
      code: 'MEDIA_NOT_READY',
      status: 409,
    });
  });

  it('issues a short-lived download only to the owner', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });

    const download = await harness.service.getDownload(customer, ticket.mediaId);
    expect(download.expiresAt).toBe('2026-06-01T12:05:00.000Z');
    expect(download.url).toContain('signature=');

    await expect(
      harness.service.getDownload(otherCustomer, ticket.mediaId),
    ).rejects.toMatchObject({ code: 'MEDIA_NOT_FOUND', status: 404 });
    await expect(harness.service.getDownload(worker, ticket.mediaId)).rejects.toMatchObject({
      code: 'MEDIA_NOT_FOUND',
    });
  });

  it('lets an operator with media:read download a ready asset', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });
    await expect(harness.service.getDownload(readOnlyAdmin, ticket.mediaId)).resolves.toBeTruthy();
  });
});

describe('MediaService moderation and deletion', () => {
  it('requires media:moderate and audits the decision', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });

    await expect(
      harness.service.adminModerateMedia(readOnlyAdmin, ticket.mediaId, {
        decision: 'reject',
        reason: 'policy violation',
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const rejected = await harness.service.adminModerateMedia(admin, ticket.mediaId, {
      decision: 'reject',
      reason: 'policy violation',
      version: 1,
    });
    expect(rejected.status).toBe('rejected');
    expect(await harness.storage.getObject(record.objectKey)).toBeNull();
    expect(harness.events).toContainEqual(
      expect.objectContaining({ action: 'media.rejected' }),
    );
  });

  it('refuses to approve unprocessed bytes', async () => {
    const harness = build();
    const { ticket } = await reserve(harness);
    await expect(
      harness.service.adminModerateMedia(admin, ticket.mediaId, {
        decision: 'approve',
        reason: 'looks fine',
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_NOT_PROCESSED', status: 409 });
  });

  it('re-processes stored bytes before approving a rejected asset', async () => {
    const harness = build();
    const bytes = buildPng();
    const record: MediaRecord = {
      id: '77777777-7777-4777-8777-777777777777',
      ownerUserId: CUSTOMER_ID,
      purpose: 'job_photo',
      status: 'rejected',
      objectKey: 'quarantine/77777777-7777-4777-8777-777777777777/token',
      contentType: 'image/png',
      byteSize: bytes.byteLength,
      checksumSha256: sha256(bytes),
      readyAt: null,
      deletedAt: null,
      createdAt: START,
      updatedAt: START,
    };
    harness.repo.assets.set(record.id, record);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');

    const approved = await harness.service.adminModerateMedia(admin, record.id, {
      decision: 'approve',
      reason: 'manual review',
      version: 1,
    });
    expect(approved.status).toBe('ready');
  });

  it('fails approval closed when the object no longer exists', async () => {
    const harness = build();
    const record: MediaRecord = {
      id: '88888888-8888-4888-8888-888888888888',
      ownerUserId: CUSTOMER_ID,
      purpose: 'job_photo',
      status: 'rejected',
      objectKey: 'quarantine/missing/token',
      contentType: 'image/png',
      byteSize: 10,
      checksumSha256: 'b'.repeat(64),
      readyAt: null,
      deletedAt: null,
      createdAt: START,
      updatedAt: START,
    };
    harness.repo.assets.set(record.id, record);
    await expect(
      harness.service.adminModerateMedia(admin, record.id, {
        decision: 'approve',
        reason: 'manual review',
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_NOT_PROCESSED' });
  });

  it('allows the owner to delete once and treats a repeat as success', async () => {
    const harness = build();
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });

    const deleted = await harness.service.deleteMedia(customer, ticket.mediaId, 1);
    expect(deleted.status).toBe('deleted');
    expect(await harness.storage.getObject(record.objectKey)).toBeNull();

    const again = await harness.service.deleteMedia(customer, ticket.mediaId, 1);
    expect(again.status).toBe('deleted');

    await expect(
      harness.service.deleteMedia(otherCustomer, ticket.mediaId, 1),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('refuses a delete with a stale version', async () => {
    const harness = build();
    const { ticket } = await reserve(harness);
    await expect(
      harness.service.deleteMedia(customer, ticket.mediaId, 2),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
  });

  it('lists assets for operations with cursor pagination', async () => {
    const harness = build();
    await reserve(harness);
    const page = await harness.service.adminListMedia(readOnlyAdmin, { limit: 1 });
    expect(page.items).toHaveLength(1);
    await expect(
      harness.service.adminListMedia(worker, { limit: 1 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('MediaService attachment authorization', () => {
  async function readyJobPhoto(harness: Harness): Promise<string> {
    const { ticket, record, bytes } = await reserve(harness);
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });
    return ticket.mediaId;
  }

  it('allows the owning customer to attach a job photo', async () => {
    const harness = build();
    harness.repo.jobs.set(JOB_ID, { id: JOB_ID, customerId: CUSTOMER_ID, status: 'open' });
    const mediaId = await readyJobPhoto(harness);

    await expect(
      harness.service.authorizeAttachment(customer, mediaId, {
        kind: 'job_photo',
        jobId: JOB_ID,
      }),
    ).resolves.toMatchObject({ mediaId, targetKind: 'job_photo', targetId: JOB_ID });
  });

  it('refuses another customer or a missing job', async () => {
    const harness = build();
    harness.repo.jobs.set(JOB_ID, { id: JOB_ID, customerId: CUSTOMER_ID, status: 'open' });
    const mediaId = await readyJobPhoto(harness);

    await expect(
      harness.service.authorizeAttachment(otherCustomer, mediaId, {
        kind: 'job_photo',
        jobId: JOB_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await expect(
      harness.service.authorizeAttachment(customer, mediaId, {
        kind: 'job_photo',
        jobId: '99999999-9999-4999-8999-999999999999',
      }),
    ).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND' });
  });

  it('refuses an attachment with the wrong purpose', async () => {
    const harness = build();
    const mediaId = await readyJobPhoto(harness);
    await expect(
      harness.service.authorizeAttachment(customer, mediaId, {
        kind: 'dispute_evidence',
        disputeId: DISPUTE_ID,
      }),
    ).rejects.toMatchObject({ code: 'PURPOSE_MISMATCH' });
  });

  it('refuses to attach an asset that is not ready', async () => {
    const harness = build();
    const { ticket } = await reserve(harness);
    await expect(
      harness.service.authorizeAttachment(customer, ticket.mediaId, {
        kind: 'job_photo',
        jobId: JOB_ID,
      }),
    ).rejects.toMatchObject({ code: 'MEDIA_NOT_READY' });
  });

  it('binds a worker document to its own worker', async () => {
    const harness = build();
    harness.repo.workerUsers.add(WORKER_USER_ID);
    const bytes = buildPng();
    const ticket = await harness.service.createUpload(worker, {
      contentType: 'image/png',
      byteSize: bytes.byteLength,
      checksumSha256: sha256(bytes),
      purpose: 'worker_document',
    });
    const record = harness.repo.assets.get(ticket.mediaId)!;
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await harness.service.completeUpload(worker, ticket.mediaId, { version: 1 });

    await expect(
      harness.service.authorizeAttachment(worker, ticket.mediaId, {
        kind: 'worker_document',
        workerUserId: WORKER_USER_ID,
      }),
    ).resolves.toMatchObject({ targetKind: 'worker_document' });

    await expect(
      harness.service.authorizeAttachment(worker, ticket.mediaId, {
        kind: 'worker_document',
        workerUserId: CUSTOMER_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('allows only dispute participants to attach evidence', async () => {
    const harness = build();
    harness.repo.disputes.set(DISPUTE_ID, {
      disputeId: DISPUTE_ID,
      bookingId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      customerId: CUSTOMER_ID,
      workerUserId: WORKER_USER_ID,
    });
    const bytes = buildPng();
    const ticket = await harness.service.createUpload(customer, {
      contentType: 'image/png',
      byteSize: bytes.byteLength,
      checksumSha256: sha256(bytes),
      purpose: 'dispute_evidence',
    });
    const record = harness.repo.assets.get(ticket.mediaId)!;
    await harness.storage.putObject(record.objectKey, bytes, 'image/png');
    await harness.service.completeUpload(customer, ticket.mediaId, { version: 1 });

    await expect(
      harness.service.authorizeAttachment(customer, ticket.mediaId, {
        kind: 'dispute_evidence',
        disputeId: DISPUTE_ID,
      }),
    ).resolves.toBeTruthy();

    await expect(
      harness.service.authorizeAttachment(otherCustomer, ticket.mediaId, {
        kind: 'dispute_evidence',
        disputeId: DISPUTE_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
