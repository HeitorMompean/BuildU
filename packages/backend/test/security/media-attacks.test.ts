import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { AuditService } from '../../src/modules/audit/audit.service.js';
import {
  MediaProcessingError,
  processImage,
} from '../../src/modules/media/media-processor.js';
import type {
  AdminMediaFilter,
  DisputeAccessRecord,
  JobAccessRecord,
  MediaInsert,
  MediaRecord,
  MediaRepository,
} from '../../src/modules/media/media.repository.js';
import { MediaService, UPLOAD_URL_TTL_SECONDS } from '../../src/modules/media/media.service.js';
import type { CreateUploadDto, MediaModerationDto } from '../../src/modules/media/dto/media.dto.js';
import { InMemoryStorage } from '../../src/providers/storage/in-memory-storage.js';
import {
  IDS,
  admin,
  customer,
  expectRejected,
  fakeDatabase,
  worker,
} from './harness.js';
import {
  HOSTILE_MEDIA,
  PLANTED_CAMERA,
  PLANTED_GPS,
  bombPng,
  buildJpeg,
  buildPng,
  oversizePng,
} from './fixtures.js';

/** Server-owned fields an attacker tries to set through the upload body. */
const SERVER_OWNED_FIELDS = ['id', 'ownerId', 'ownerUserId', 'status', 'objectKey', 'createdAt', 'readyAt'] as const;

const NOW = new Date('2026-06-01T12:00:00.000Z');

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function uploadBody(bytes: Uint8Array, overrides: Partial<CreateUploadDto> = {}): CreateUploadDto {
  return {
    contentType: 'image/png',
    byteSize: bytes.byteLength,
    checksumSha256: sha256(bytes),
    purpose: 'job_photo',
    ...overrides,
  };
}

class FakeMediaRepository {
  readonly assets = new Map<string, MediaRecord>();
  readonly inserts: MediaInsert[] = [];
  readonly jobs = new Map<string, JobAccessRecord>();
  readonly disputes = new Map<string, DisputeAccessRecord>();
  readonly workerUsers = new Set<string>();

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
      createdAt: NOW,
      updatedAt: NOW,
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

  async markProcessing(_trx: unknown, id: string): Promise<boolean> {
    return this.transition(id, ['quarantine'], 'processing');
  }

  async markReady(
    _trx: unknown,
    id: string,
    details: { readonly byteSize: number; readonly checksumSha256: string },
  ): Promise<boolean> {
    const record = this.assets.get(id);
    if (!record) return false;
    this.assets.set(id, {
      ...record,
      status: 'ready',
      byteSize: details.byteSize,
      checksumSha256: details.checksumSha256,
      readyAt: NOW,
      updatedAt: NOW,
    });
    return true;
  }

  async markRejected(_trx: unknown, id: string): Promise<boolean> {
    const record = this.assets.get(id);
    if (!record || record.status === 'deleted') return false;
    this.assets.set(id, { ...record, status: 'rejected', readyAt: null, updatedAt: NOW });
    return true;
  }

  async markDeleted(_trx: unknown, id: string): Promise<boolean> {
    const record = this.assets.get(id);
    if (!record) return false;
    this.assets.set(id, {
      ...record,
      status: 'deleted',
      deletedAt: NOW,
      updatedAt: NOW,
    });
    return true;
  }

  async listForAdmin(_filter: AdminMediaFilter): Promise<readonly MediaRecord[]> {
    return [...this.assets.values()];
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

  private transition(id: string, from: readonly string[], to: string): boolean {
    const record = this.assets.get(id);
    if (!record || !from.includes(record.status)) return false;
    this.assets.set(id, { ...record, status: to, updatedAt: NOW });
    return true;
  }
}

interface MediaHarness {
  readonly repo: FakeMediaRepository;
  readonly storage: InMemoryStorage;
  readonly service: MediaService;
}

function mediaHarness(): MediaHarness {
  const repo = new FakeMediaRepository();
  const storage = new InMemoryStorage(() => NOW);
  const database = fakeDatabase();
  const service = new MediaService(
    repo as unknown as MediaRepository,
    storage,
    new AuditService(),
    database.db,
    () => NOW,
  );
  return { repo, storage, service };
}

/** Uploads bytes for the owner and returns the media id and its key. */
async function uploadAndStore(
  harness: MediaHarness,
  actorId: string,
  bytes: Uint8Array,
  overrides: Partial<CreateUploadDto> = {},
): Promise<{ mediaId: string; objectKey: string; body: CreateUploadDto }> {
  const body = uploadBody(bytes, overrides);
  const ticket = await harness.service.createUpload(customer(actorId), body);
  const record = harness.repo.assets.get(ticket.mediaId);
  if (!record) throw new Error('upload was not recorded');
  await harness.storage.putObject(record.objectKey, bytes, body.contentType);
  return { mediaId: ticket.mediaId, objectKey: record.objectKey, body };
}

describe('media/key — server-chosen keys and server-owned fields', () => {
  it('ignores every client-supplied server field', async () => {
    const harness = mediaHarness();
    const bytes = buildPng();
    const body: Record<string, unknown> = { ...uploadBody(bytes) };
    for (const field of SERVER_OWNED_FIELDS) body[field] = 'attacker-controlled';

    const ticket = await harness.service.createUpload(
      customer(IDS.customerA),
      body as unknown as CreateUploadDto,
    );
    const insert = harness.repo.inserts[0];
    expect(insert?.ownerUserId).toBe(IDS.customerA);
    expect(insert?.objectKey).not.toBe('public/attacker-chosen-key');
    expect(insert?.objectKey.startsWith(`quarantine/${ticket.mediaId}/`)).toBe(true);
    expect(insert?.id).toBe(ticket.mediaId);
  });

  it('generates a high-entropy key that differs per upload', async () => {
    const harness = mediaHarness();
    const bytes = buildPng();
    const first = await harness.service.createUpload(customer(IDS.customerA), uploadBody(bytes));
    const second = await harness.service.createUpload(customer(IDS.customerA), uploadBody(bytes));
    const firstKey = harness.repo.assets.get(first.mediaId)?.objectKey ?? '';
    const secondKey = harness.repo.assets.get(second.mediaId)?.objectKey ?? '';

    expect(firstKey).not.toBe(secondKey);
    const token = firstKey.split('/').at(-1) ?? '';
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(token).not.toContain(first.mediaId);
  });

  it('signs a short-lived, content-constrained upload URL', async () => {
    const harness = mediaHarness();
    const bytes = buildPng();
    const ticket = await harness.service.createUpload(customer(IDS.customerA), uploadBody(bytes));
    const url = new URL(ticket.uploadUrl);

    expect(Date.parse(ticket.expiresAt)).toBe(NOW.getTime() + UPLOAD_URL_TTL_SECONDS * 1000);
    expect(ticket.expiresAt).toBe(new Date(NOW.getTime() + 600_000).toISOString());
    expect(url.searchParams.get('signature')).toMatch(/^[a-f0-9]{64}$/);
    expect(ticket.requiredHeaders['Content-Type']).toBe('image/png');
    expect(ticket.requiredHeaders['Content-Length']).toBe(String(bytes.byteLength));
  });

  it('rejects an operator or system principal from uploading participant media', async () => {
    const harness = mediaHarness();
    const body = uploadBody(buildPng());
    await expectRejected(
      harness.service.createUpload(admin('media:moderate'), body),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
    await expectRejected(
      harness.service.createUpload({ kind: 'system', reason: 'synthetic' }, body),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
  });
});

describe('media/idor — cross-user access', () => {
  it('hides another owner’s asset on completion and download', async () => {
    const harness = mediaHarness();
    const bytes = buildPng();
    const { mediaId } = await uploadAndStore(harness, IDS.customerA, bytes);

    await expectRejected(
      harness.service.completeUpload(customer(IDS.customerB), mediaId, { version: 1 }),
      { codes: ['MEDIA_NOT_FOUND'], statuses: [404] },
    );
    await expectRejected(harness.service.getDownload(customer(IDS.customerB), mediaId), {
      codes: ['MEDIA_NOT_FOUND'],
      statuses: [404],
    });
  });

  it('does not let another user delete an asset', async () => {
    const harness = mediaHarness();
    const { mediaId } = await uploadAndStore(harness, IDS.customerA, buildPng());
    await expectRejected(harness.service.deleteMedia(customer(IDS.customerB), mediaId, 1), {
      codes: ['FORBIDDEN'],
      statuses: [403],
    });
    expect(harness.repo.assets.get(mediaId)?.status).toBe('quarantine');
  });
});

describe('media/not-ready — lifecycle gating', () => {
  it('refuses downloads of quarantined, rejected and deleted assets', async () => {
    const harness = mediaHarness();
    const { mediaId, objectKey } = await uploadAndStore(harness, IDS.customerA, buildPng());

    await expectRejected(harness.service.getDownload(customer(IDS.customerA), mediaId), {
      codes: ['MEDIA_NOT_READY'],
      statuses: [409],
    });

    // A spoofed file is rejected and its object removed; the download stays closed.
    const spoofed = await uploadAndStore(harness, IDS.customerA, buildPng(), {
      contentType: 'image/jpeg',
    });
    await expectRejected(
      harness.service.completeUpload(customer(IDS.customerA), spoofed.mediaId, { version: 1 }),
      { codes: ['SPOOFED_CONTENT_TYPE'], statuses: [422] },
    );
    expect(harness.repo.assets.get(spoofed.mediaId)?.status).toBe('rejected');
    expect(harness.storage.peek(spoofed.objectKey)).toBeUndefined();
    await expectRejected(harness.service.getDownload(customer(IDS.customerA), spoofed.mediaId), {
      codes: ['MEDIA_NOT_READY'],
      statuses: [409],
    });

    await harness.service.deleteMedia(customer(IDS.customerA), mediaId, 1);
    expect(harness.storage.peek(objectKey)).toBeUndefined();
    await expectRejected(harness.service.getDownload(customer(IDS.customerA), mediaId), {
      codes: ['MEDIA_NOT_FOUND'],
      statuses: [404],
    });
  });

  it('rejects an upload whose bytes never arrived', async () => {
    const harness = mediaHarness();
    const bytes = buildPng();
    const ticket = await harness.service.createUpload(customer(IDS.customerA), uploadBody(bytes));
    await expectRejected(
      harness.service.completeUpload(customer(IDS.customerA), ticket.mediaId, { version: 1 }),
      { codes: ['UPLOAD_NOT_FOUND'], statuses: [409] },
    );
    expect(harness.repo.assets.get(ticket.mediaId)?.status).toBe('rejected');
  });

  it('rejects bytes that do not match the authorized size or checksum', async () => {
    const harness = mediaHarness();
    const bytes = buildPng();
    const wrongSize = await uploadAndStore(harness, IDS.customerA, bytes, {
      byteSize: bytes.byteLength + 10,
    });
    await expectRejected(
      harness.service.completeUpload(customer(IDS.customerA), wrongSize.mediaId, { version: 1 }),
      { codes: ['UPLOAD_SIZE_MISMATCH'], statuses: [409] },
    );

    const wrongChecksum = await uploadAndStore(harness, IDS.customerA, bytes, {
      checksumSha256: 'a'.repeat(64),
    });
    await expectRejected(
      harness.service.completeUpload(customer(IDS.customerA), wrongChecksum.mediaId, { version: 1 }),
      { codes: ['CHECKSUM_MISMATCH'], statuses: [422] },
    );
  });

  it('expires an upload after the fixed window', async () => {
    const repo = new FakeMediaRepository();
    const storage = new InMemoryStorage(() => NOW);
    let clock = NOW;
    const service = new MediaService(
      repo as unknown as MediaRepository,
      storage,
      new AuditService(),
      fakeDatabase().db,
      () => clock,
    );
    const bytes = buildPng();
    const body = uploadBody(bytes);
    const ticket = await service.createUpload(customer(IDS.customerA), body);
    const key = repo.assets.get(ticket.mediaId)?.objectKey ?? '';
    await storage.putObject(key, bytes, 'image/png');

    clock = new Date(NOW.getTime() + 16 * 60_000);
    await expectRejected(service.completeUpload(customer(IDS.customerA), ticket.mediaId, { version: 1 }), {
      codes: ['UPLOAD_EXPIRED'],
      statuses: [409],
    });
    expect(repo.assets.get(ticket.mediaId)?.status).toBe('rejected');
  });
});

describe('media/malicious-bytes — hostile uploads', () => {
  it('rejects markup, executables, archives and polyglots', () => {
    for (const attack of HOSTILE_MEDIA) {
      expect(() =>
        processImage({ declaredContentType: 'image/png', bytes: attack.bytes }),
      ).toThrow(MediaProcessingError);
    }
  });

  it('rejects spoofed MIME, truncated files, bad CRCs and decompression bombs', () => {
    const png = buildPng();
    expect(() => processImage({ declaredContentType: 'image/jpeg', bytes: png })).toThrow(
      /declared content type does not match/,
    );
    expect(() =>
      processImage({ declaredContentType: 'image/png', bytes: png.subarray(0, png.length - 12) }),
    ).toThrow(MediaProcessingError);
    expect(() =>
      processImage({ declaredContentType: 'image/png', bytes: buildPng({ corruptCrc: true }) }),
    ).toThrow(/checksum/);
    expect(() =>
      processImage({ declaredContentType: 'image/png', bytes: bombPng() }),
    ).toThrow(/policy limit/);
    expect(() =>
      processImage({ declaredContentType: 'image/png', bytes: oversizePng(10 * 1024 * 1024 + 1) }),
    ).toThrow(/size limit/);
  });

  it('rejects trailing bytes appended to a valid image', () => {
    const polyglot = Buffer.concat([buildPng(), Buffer.from('<script>alert(1)</script>')]);
    expect(() => processImage({ declaredContentType: 'image/png', bytes: polyglot })).toThrow(
      /trailing bytes/,
    );
  });

  it('leaves a hostile upload rejected, unreadable and objectless', async () => {
    const harness = mediaHarness();
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const { mediaId, objectKey } = await uploadAndStore(harness, IDS.customerA, svgBytes);

    await expectRejected(
      harness.service.completeUpload(customer(IDS.customerA), mediaId, { version: 1 }),
      { codes: ['UNSUPPORTED_CONTENT_TYPE', 'NOT_AN_IMAGE'], statuses: [422] },
    );
    expect(harness.repo.assets.get(mediaId)?.status).toBe('rejected');
    expect(harness.storage.peek(objectKey)).toBeUndefined();
    await expectRejected(harness.service.getDownload(customer(IDS.customerA), mediaId), {
      codes: ['MEDIA_NOT_READY'],
      statuses: [409],
    });
  });

  it('refuses a declared type outside the allowlist before reserving anything', async () => {
    const harness = mediaHarness();
    await expectRejected(
      harness.service.createUpload(customer(IDS.customerA), {
        contentType: 'image/svg+xml',
        byteSize: 10,
        checksumSha256: 'a'.repeat(64),
        purpose: 'job_photo',
      } as unknown as CreateUploadDto),
      { codes: ['UNSUPPORTED_CONTENT_TYPE'], statuses: [400] },
    );
    expect(harness.repo.inserts).toHaveLength(0);
  });
});

describe('media/metadata — EXIF/GPS removal and short-lived downloads', () => {
  it('strips planted GPS/EXIF from JPEG before it becomes ready', async () => {
    const harness = mediaHarness();
    const jpeg = buildJpeg();
    const { mediaId, objectKey } = await uploadAndStore(harness, IDS.customerA, jpeg, {
      contentType: 'image/jpeg',
    });

    const asset = await harness.service.completeUpload(customer(IDS.customerA), mediaId, {
      version: 1,
    });
    expect(asset.status).toBe('ready');

    const stored = harness.storage.peek(objectKey)?.bytes ?? new Uint8Array();
    const text = Buffer.from(stored).toString('latin1');
    expect(text).not.toContain('Exif');
    expect(text).not.toContain(PLANTED_GPS);
    expect(text).not.toContain(PLANTED_CAMERA);
    expect(stored.byteLength).toBeLessThan(jpeg.byteLength);
    expect(asset.checksumSha256).toBe(sha256(stored));
    expect(asset.byteSize).toBe(stored.byteLength);
  });

  it('strips planted GPS from a PNG eXIf chunk', async () => {
    const harness = mediaHarness();
    const png = buildPng({ withExif: true });
    const { mediaId, objectKey } = await uploadAndStore(harness, IDS.customerA, png);

    await harness.service.completeUpload(customer(IDS.customerA), mediaId, { version: 1 });
    const stored = Buffer.from(harness.storage.peek(objectKey)?.bytes ?? new Uint8Array()).toString('latin1');
    expect(stored).not.toContain(PLANTED_GPS);
    expect(stored).not.toContain('eXIf');
  });

  it('issues a short-lived download only for the owner or an operator', async () => {
    const harness = mediaHarness();
    const { mediaId } = await uploadAndStore(harness, IDS.customerA, buildPng());
    await harness.service.completeUpload(customer(IDS.customerA), mediaId, { version: 1 });

    const download = await harness.service.getDownload(customer(IDS.customerA), mediaId);
    expect(Date.parse(download.expiresAt)).toBe(NOW.getTime() + 300_000);
    expect(new URL(download.url).searchParams.get('signature')).toBeTruthy();

    const operatorDownload = await harness.service.getDownload(
      admin('media:read'),
      mediaId,
    );
    expect(operatorDownload.url).toContain('memory://');
    await expectRejected(harness.service.getDownload(admin('jobs:read'), mediaId), {
      codes: ['MEDIA_NOT_FOUND'],
      statuses: [404],
    });
  });
});

describe('media/attachment — cross-resource attachment', () => {
  it('refuses another user’s asset, a non-ready asset and a purpose mismatch', async () => {
    const harness = mediaHarness();
    harness.repo.jobs.set(IDS.jobA, { id: IDS.jobA, customerId: IDS.customerA, status: 'open' });
    harness.repo.jobs.set(IDS.jobB, { id: IDS.jobB, customerId: IDS.customerB, status: 'open' });
    const { mediaId } = await uploadAndStore(harness, IDS.customerA, buildPng());

    await expectRejected(
      harness.service.authorizeAttachment(customer(IDS.customerA), mediaId, {
        kind: 'job_photo',
        jobId: IDS.jobA,
      }),
      { codes: ['MEDIA_NOT_READY'], statuses: [409] },
    );

    await harness.service.completeUpload(customer(IDS.customerA), mediaId, { version: 1 });

    await expectRejected(
      harness.service.authorizeAttachment(customer(IDS.customerB), mediaId, {
        kind: 'job_photo',
        jobId: IDS.jobA,
      }),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );

    await expectRejected(
      harness.service.authorizeAttachment(customer(IDS.customerA), mediaId, {
        kind: 'job_photo',
        jobId: IDS.jobB,
      }),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );

    await expectRejected(
      harness.service.authorizeAttachment(customer(IDS.customerA), mediaId, {
        kind: 'worker_document',
        workerUserId: IDS.customerA,
      }),
      { codes: ['PURPOSE_MISMATCH'], statuses: [409] },
    );

    const receipt = await harness.service.authorizeAttachment(customer(IDS.customerA), mediaId, {
      kind: 'job_photo',
      jobId: IDS.jobA,
    });
    expect(receipt).toEqual({
      mediaId,
      purpose: 'job_photo',
      targetKind: 'job_photo',
      targetId: IDS.jobA,
    });
  });

  it('allows dispute evidence only for a dispute participant', async () => {
    const harness = mediaHarness();
    harness.repo.disputes.set(IDS.disputeA, {
      disputeId: IDS.disputeA,
      bookingId: IDS.bookingA,
      customerId: IDS.customerA,
      workerUserId: IDS.workerAUser,
    });
    const { mediaId } = await uploadAndStore(harness, IDS.customerA, buildPng(), {
      purpose: 'dispute_evidence',
    });
    await harness.service.completeUpload(customer(IDS.customerA), mediaId, { version: 1 });

    await expectRejected(
      harness.service.authorizeAttachment(customer(IDS.customerB), mediaId, {
        kind: 'dispute_evidence',
        disputeId: IDS.disputeA,
      }),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );

    // Being a dispute participant does not grant ownership of someone else's asset.
    await expectRejected(
      harness.service.authorizeAttachment(worker(IDS.workerAUser), mediaId, {
        kind: 'dispute_evidence',
        disputeId: IDS.disputeA,
      }),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
  });
});

describe('media/moderation — operator actions', () => {
  it('refuses moderation without media:moderate and approval before processing', async () => {
    const harness = mediaHarness();
    const { mediaId } = await uploadAndStore(harness, IDS.customerA, buildPng());
    const decision = {
      decision: 'approve',
      reason: 'looks fine',
      version: 1,
    } as MediaModerationDto;

    await expectRejected(
      harness.service.adminModerateMedia(customer(IDS.customerA), mediaId, decision),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
    await expectRejected(
      harness.service.adminModerateMedia(admin('media:read'), mediaId, decision),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
    await expectRejected(
      harness.service.adminModerateMedia(admin('media:moderate'), mediaId, decision),
      { codes: ['MEDIA_NOT_PROCESSED'], statuses: [409] },
    );
  });

  it('rejects a ready asset on operator decision and keeps it unreadable', async () => {
    const harness = mediaHarness();
    const { mediaId, objectKey } = await uploadAndStore(harness, IDS.customerA, buildPng());
    await harness.service.completeUpload(customer(IDS.customerA), mediaId, { version: 1 });

    const rejected = await harness.service.adminModerateMedia(
      admin('media:moderate'),
      mediaId,
      { decision: 'reject', reason: 'policy violation', version: 1 } as MediaModerationDto,
    );
    expect(rejected.status).toBe('rejected');
    expect(harness.storage.peek(objectKey)).toBeUndefined();
    await expectRejected(harness.service.getDownload(customer(IDS.customerA), mediaId), {
      codes: ['MEDIA_NOT_READY'],
      statuses: [409],
    });
  });

  it('refuses operator listing without media:read', async () => {
    const harness = mediaHarness();
    await expectRejected(
      harness.service.adminListMedia(admin('jobs:read'), { limit: 10 }),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
  });
});
