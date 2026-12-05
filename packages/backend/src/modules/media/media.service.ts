import { Inject, Injectable } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js. Fixing that needs the ROOT lease.
import { hasPermission, type AdminPermission, type Principal } from '@hs/domain/src/index.js';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import {
  MediaProcessingError,
  isSupportedContentType,
  processImage,
  sha256Hex,
  MAX_MEDIA_BYTES,
} from './media-processor.js';
import { MediaRepository, type MediaRecord } from './media.repository.js';
import type {
  AdminMediaPageDto,
  AdminMediaQueryDto,
  CompleteUploadDto,
  CreateUploadDto,
  MediaAssetDto,
  MediaDownloadDto,
  MediaModerationDto,
  UploadTicketDto,
} from './dto/media.dto.js';
import { STORAGE_PORT, type StoragePort } from '../../providers/storage/storage.port.js';

/**
 * Media lifecycle. Everything is private by default:
 *
 *   quarantine -> processing -> ready | rejected -> deleted
 *
 * Upload bytes are authorized with a short-lived presigned PUT constrained by
 * the declared content type and byte length. The client never chooses an
 * object key, and no object is readable until it is `ready` and the caller is
 * the owner (or an operator with `media:read`).
 *
 * Contract/schema gaps reported in the PR: `media_assets` has no upload-expiry,
 * processing-error, attachment or moderation columns, and the DTOs have no
 * resource id, so expiry is derived from `created_at`, rejection reasons are
 * audited rather than stored, and attachment authorization is a seam that a
 * later DB/CONTRACTS round can persist.
 */

/** Injection token for the clock so tests can pin time deterministically. */
export const MEDIA_CLOCK = Symbol.for('hs.media.clock');
export type MediaClock = () => Date;

/** How long a client may take to upload into a reserved key. */
export const UPLOAD_TTL_SECONDS = 900;
export const UPLOAD_URL_TTL_SECONDS = 600;
export const DOWNLOAD_URL_TTL_SECONDS = 300;
/** `media_assets` has no version column; the contract still requires one. */
export const MEDIA_VERSION = 1;
const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 100;

export type AttachmentTarget =
  | { readonly kind: 'job_photo'; readonly jobId: string }
  | { readonly kind: 'worker_document'; readonly workerUserId: string }
  | { readonly kind: 'dispute_evidence'; readonly disputeId: string };

export interface AttachmentReceipt {
  readonly mediaId: string;
  readonly purpose: string;
  readonly targetKind: AttachmentTarget['kind'];
  readonly targetId: string;
}

export interface ProcessingOutcome {
  readonly mediaId: string;
  readonly status: 'ready' | 'rejected' | 'skipped' | 'missing';
  readonly code?: string;
}

@Injectable()
export class MediaService {
  constructor(
    private readonly repo: MediaRepository,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
    @Inject(MEDIA_CLOCK) private readonly now: MediaClock,
  ) {}

  async createUpload(actor: Principal, body: CreateUploadDto): Promise<UploadTicketDto> {
    const ownerUserId = requireParticipantUser(actor);
    assertUploadRequest(body);

    const mediaId = randomUUID();
    const record = await withTransaction(this.db, (trx) =>
      this.repo.insert(trx, {
        id: mediaId,
        ownerUserId,
        purpose: body.purpose,
        objectKey: buildObjectKey(mediaId),
        contentType: body.contentType,
        byteSize: body.byteSize,
        checksumSha256: body.checksumSha256,
      }),
    );

    const ticket = await this.presign(
      () =>
        this.storage.presignUpload({
          key: record.objectKey,
          expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
          contentType: record.contentType,
          contentLength: record.byteSize,
        }),
    );

    await this.audit.record({
      actorUserId: ownerUserId,
      actorType: 'user',
      action: 'media.upload_reserved',
      targetType: 'media',
      targetId: record.id,
      metadata: { purpose: record.purpose, contentType: record.contentType },
    });

    return {
      mediaId: record.id,
      uploadUrl: ticket.url,
      requiredHeaders: { ...ticket.requiredHeaders },
      expiresAt: ticket.expiresAt,
    };
  }

  /**
   * Confirms an upload and processes it. Repeating the call is safe: a finished
   * asset is returned as-is, and a concurrent completion sees `processing`.
   */
  async completeUpload(
    actor: Principal,
    mediaId: string,
    body: CompleteUploadDto,
  ): Promise<MediaAssetDto> {
    const asset = await this.repo.findById(mediaId);
    if (!asset || asset.status === 'deleted') throw mediaNotFound();
    requireOwner(actor, asset);

    if (asset.status === 'ready' || asset.status === 'rejected') return toAsset(asset);
    if (asset.status === 'processing') return toAsset(asset);
    assertExpectedVersion(body.version);

    const processed = await this.runProcessing(asset, { enforceExpiry: true });
    return toAsset(processed);
  }

  /**
   * Round 8 seam: the queue worker calls this with an asset id and gets the
   * outcome. No polling, retries or SQS access live in this round.
   */
  async processUploadedAsset(mediaId: string): Promise<ProcessingOutcome> {
    const asset = await this.repo.findById(mediaId);
    if (!asset) return { mediaId, status: 'missing' };
    if (asset.status !== 'quarantine') {
      return asset.status === 'ready' || asset.status === 'rejected'
        ? { mediaId, status: asset.status }
        : { mediaId, status: 'skipped' };
    }
    const result = await this.runProcessing(asset, { enforceExpiry: false });
    const status =
      result.status === 'ready' || result.status === 'rejected' ? result.status : 'skipped';
    return { mediaId, status };
  }

  async getDownload(actor: Principal, mediaId: string): Promise<MediaDownloadDto> {
    const asset = await this.repo.findById(mediaId);
    if (!asset || asset.status === 'deleted') throw mediaNotFound();

    const isOwner = actorUserId(actor) === asset.ownerUserId;
    const isAdmin = hasPermission(actor, 'media:read');
    if (!isOwner && !isAdmin) {
      // Cross-user access is indistinguishable from a missing asset.
      throw mediaNotFound();
    }
    if (asset.status !== 'ready') {
      throw new AppError('MEDIA_NOT_READY', 'only a ready asset can be downloaded', 409);
    }

    const presigned = await this.presign(() =>
      this.storage.presignDownload({
        key: asset.objectKey,
        expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
      }),
    );
    return { url: presigned.url, expiresAt: presigned.expiresAt };
  }

  async adminListMedia(actor: Principal, query: AdminMediaQueryDto): Promise<AdminMediaPageDto> {
    requirePermission(actor, 'media:read');
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const rows = await this.repo.listForAdmin({
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.purpose !== undefined ? { purpose: query.purpose } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toAsset),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  /**
   * Operator moderation. Rejection is always allowed. Approval is only allowed
   * after processing succeeded: an operator cannot promote raw, unprocessed
   * bytes to `ready`. A rejected asset is re-processed from storage first.
   */
  async adminModerateMedia(
    actor: Principal,
    mediaId: string,
    body: MediaModerationDto,
  ): Promise<MediaAssetDto> {
    requirePermission(actor, 'media:moderate');
    const asset = await this.repo.findById(mediaId);
    if (!asset || asset.status === 'deleted') throw mediaNotFound();
    assertExpectedVersion(body.version);

    if (body.decision === 'reject') {
      await withTransaction(this.db, async (trx) => {
        const locked = await this.repo.lockById(trx, mediaId);
        if (!locked || locked.status === 'deleted') throw mediaNotFound();
        await this.repo.markRejected(trx, mediaId);
      });
      await this.deleteObjectQuietly(asset.objectKey, asset.id);
    } else {
      if (asset.status === 'quarantine' || asset.status === 'processing') {
        throw new AppError(
          'MEDIA_NOT_PROCESSED',
          'processing must finish before an asset can be approved',
          409,
        );
      }
      if (asset.status === 'rejected') {
        const reprocessed = await this.reprocessStoredBytes(asset);
        if (!reprocessed) {
          throw new AppError(
            'MEDIA_NOT_PROCESSED',
            'the stored object is unavailable or failed validation; it cannot be approved',
            409,
          );
        }
      }
    }

    await this.audit.record({
      actorUserId: actorUserId(actor),
      actorType: 'admin',
      action: body.decision === 'approve' ? 'media.approved' : 'media.rejected',
      targetType: 'media',
      targetId: mediaId,
      metadata: { reason: body.reason, previousStatus: asset.status },
    });

    const updated = await this.repo.findById(mediaId);
    if (!updated) throw mediaNotFound();
    return toAsset(updated);
  }

  /** Owner- or operator-initiated soft delete; the object is removed too. */
  async deleteMedia(actor: Principal, mediaId: string, expectedVersion: number): Promise<MediaAssetDto> {
    const asset = await this.repo.findById(mediaId);
    if (!asset) throw mediaNotFound();
    const isOwner = actorUserId(actor) === asset.ownerUserId;
    const isAdmin = hasPermission(actor, 'media:moderate');
    if (!isOwner && !isAdmin) {
      throw new AppError('FORBIDDEN', 'not permitted to delete this media asset', 403);
    }
    if (asset.status === 'deleted') return toAsset(asset);
    assertExpectedVersion(expectedVersion);

    await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockById(trx, mediaId);
      if (!locked) throw mediaNotFound();
      await this.repo.markDeleted(trx, mediaId);
    });

    await this.deleteObjectQuietly(asset.objectKey, asset.id);
    await this.audit.record({
      actorUserId: actorUserId(actor),
      actorType: isAdmin ? 'admin' : 'user',
      action: 'media.deleted',
      targetType: 'media',
      targetId: mediaId,
      metadata: { previousStatus: asset.status },
    });

    const updated = await this.repo.findById(mediaId);
    if (!updated) throw mediaNotFound();
    return toAsset(updated);
  }

  /**
   * Attachment seam. There is no attachment column or DTO field yet, so this
   * returns a receipt instead of persisting anything. It enforces that the
   * asset is owned, ready, has a matching purpose, and that the actor can
   * access the target resource.
   */
  async authorizeAttachment(
    actor: Principal,
    mediaId: string,
    target: AttachmentTarget,
  ): Promise<AttachmentReceipt> {
    const asset = await this.repo.findById(mediaId);
    if (!asset || asset.status === 'deleted') throw mediaNotFound();
    if (asset.ownerUserId !== actorUserId(actor)) {
      throw new AppError('FORBIDDEN', 'the asset belongs to another user', 403);
    }
    if (asset.status !== 'ready') {
      throw new AppError('MEDIA_NOT_READY', 'only a ready asset can be attached', 409);
    }
    if (asset.purpose !== target.kind) {
      throw new AppError('PURPOSE_MISMATCH', 'the asset purpose does not match the attachment', 409);
    }

    switch (target.kind) {
      case 'job_photo': {
        const job = await this.repo.findJobAccess(target.jobId);
        if (!job) throw new AppError('TARGET_NOT_FOUND', 'job not found', 404);
        if (job.customerId !== actorUserId(actor)) {
          throw new AppError('FORBIDDEN', 'only the owning customer may attach photos to a job', 403);
        }
        return { mediaId, purpose: asset.purpose, targetKind: target.kind, targetId: job.id };
      }
      case 'worker_document': {
        if (actor.kind !== 'worker' || actor.userId !== target.workerUserId) {
          throw new AppError('FORBIDDEN', 'a worker document belongs to its own worker', 403);
        }
        if (!(await this.repo.workerProfileExistsForUser(target.workerUserId))) {
          throw new AppError('TARGET_NOT_FOUND', 'worker profile not found', 404);
        }
        return {
          mediaId,
          purpose: asset.purpose,
          targetKind: target.kind,
          targetId: target.workerUserId,
        };
      }
      case 'dispute_evidence': {
        const dispute = await this.repo.findDisputeAccess(target.disputeId);
        if (!dispute) throw new AppError('TARGET_NOT_FOUND', 'dispute not found', 404);
        const actorId = actorUserId(actor);
        if (actorId !== dispute.customerId && actorId !== dispute.workerUserId) {
          throw new AppError('FORBIDDEN', 'only dispute participants may attach evidence', 403);
        }
        return {
          mediaId,
          purpose: asset.purpose,
          targetKind: target.kind,
          targetId: dispute.disputeId,
        };
      }
    }
  }

  private async runProcessing(
    asset: MediaRecord,
    options: { readonly enforceExpiry: boolean },
  ): Promise<MediaRecord> {
    if (options.enforceExpiry) {
      const expiresAt = asset.createdAt.getTime() + UPLOAD_TTL_SECONDS * 1000;
      if (this.now().getTime() >= expiresAt) {
        await this.rejectAsset(asset, 'UPLOAD_EXPIRED');
        throw new AppError('UPLOAD_EXPIRED', 'the upload window has expired', 409);
      }
    }

    const head = await this.headQuietly(asset.objectKey);
    if (!head) {
      await this.rejectAsset(asset, 'UPLOAD_NOT_FOUND');
      throw new AppError('UPLOAD_NOT_FOUND', 'no uploaded object exists for this asset', 409);
    }
    if (head.contentLength !== asset.byteSize) {
      await this.rejectAsset(asset, 'UPLOAD_SIZE_MISMATCH');
      throw new AppError(
        'UPLOAD_SIZE_MISMATCH',
        'the uploaded object does not match the authorized byte length',
        409,
      );
    }

    const started = await withTransaction(this.db, (trx) => this.repo.markProcessing(trx, asset.id));
    if (!started) {
      const current = await this.repo.findById(asset.id);
      if (!current) throw mediaNotFound();
      return current;
    }

    const bytes = await this.readObject(asset, 'UPLOAD_NOT_FOUND');
    if (bytes.byteLength !== asset.byteSize) {
      await this.rejectAsset(asset, 'UPLOAD_SIZE_MISMATCH');
      throw new AppError('UPLOAD_SIZE_MISMATCH', 'the uploaded byte length changed', 409);
    }
    if (asset.checksumSha256 !== null && sha256Hex(bytes) !== asset.checksumSha256) {
      await this.rejectAsset(asset, 'CHECKSUM_MISMATCH');
      throw new AppError('CHECKSUM_MISMATCH', 'the uploaded bytes do not match the checksum', 422);
    }

    let processed: ReturnType<typeof processImage>;
    try {
      processed = processImage({ declaredContentType: asset.contentType, bytes });
    } catch (error) {
      if (error instanceof MediaProcessingError) {
        await this.rejectAsset(asset, error.code);
        throw new AppError(error.code, error.message, 422);
      }
      await this.rejectAsset(asset, 'MALFORMED_IMAGE');
      throw new AppError('MALFORMED_IMAGE', 'the image could not be processed', 422);
    }

    try {
      // Overwrite the quarantined original with the stripped bytes so metadata
      // never survives in storage, and no separate public copy exists.
      await this.storage.putObject(asset.objectKey, processed.bytes, processed.contentType);
    } catch {
      await this.rejectAsset(asset, 'STORAGE_UNAVAILABLE');
      throw storageUnavailable();
    }

    await withTransaction(this.db, (trx) =>
      this.repo.markReady(trx, asset.id, {
        byteSize: processed.byteSize,
        checksumSha256: processed.checksumSha256,
      }),
    );

    const updated = await this.repo.findById(asset.id);
    if (!updated) throw mediaNotFound();

    await this.audit.record({
      actorUserId: null,
      actorType: 'system',
      action: 'media.processed',
      targetType: 'media',
      targetId: asset.id,
      metadata: {
        contentType: processed.contentType,
        width: processed.width,
        height: processed.height,
        strippedChunks: processed.strippedChunks,
      },
    });

    return updated;
  }

  /** Re-runs validation over the stored object for an operator approval. */
  private async reprocessStoredBytes(asset: MediaRecord): Promise<boolean> {
    const response = await this.tryObject(asset.objectKey);
    if (!response) return false;
    try {
      const processed = processImage({ declaredContentType: asset.contentType, bytes: response });
      await this.storage.putObject(asset.objectKey, processed.bytes, processed.contentType);
      await withTransaction(this.db, (trx) =>
        this.repo.markReady(trx, asset.id, {
          byteSize: processed.byteSize,
          checksumSha256: processed.checksumSha256,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }

  private async readObject(asset: MediaRecord, code: string): Promise<Uint8Array> {
    const bytes = await this.tryObject(asset.objectKey);
    if (!bytes) {
      await this.rejectAsset(asset, code);
      throw new AppError(code, 'no uploaded object exists for this asset', 409);
    }
    return bytes;
  }

  private async tryObject(key: string): Promise<Uint8Array | null> {
    try {
      return await this.storage.getObject(key);
    } catch {
      throw storageUnavailable();
    }
  }

  private async headQuietly(key: string) {
    try {
      return await this.storage.headObject(key);
    } catch {
      throw storageUnavailable();
    }
  }

  private async rejectAsset(asset: MediaRecord, code: string): Promise<void> {
    await withTransaction(this.db, (trx) => this.repo.markRejected(trx, asset.id));
    await this.deleteObjectQuietly(asset.objectKey, asset.id);
    await this.audit.record({
      actorUserId: null,
      actorType: 'system',
      action: 'media.rejected',
      targetType: 'media',
      targetId: asset.id,
      metadata: { code },
    });
  }

  private async deleteObjectQuietly(key: string, mediaId: string): Promise<void> {
    try {
      await this.storage.deleteObject(key);
    } catch {
      // The row is already terminal, so a failed object delete must not make
      // the API look successful when it is not. It is audited for the
      // lifecycle/cleanup job instead of leaking provider details.
      await this.audit.record({
        actorUserId: null,
        actorType: 'system',
        action: 'media.object_delete_failed',
        targetType: 'media',
        targetId: mediaId,
        metadata: {},
      });
    }
  }

  private async presign(
    sign: () => Promise<{ url: string; expiresAt: string; requiredHeaders: Readonly<Record<string, string>> }>,
  ) {
    try {
      return await sign();
    } catch {
      throw storageUnavailable();
    }
  }
}

function requireParticipantUser(actor: Principal): string {
  if (actor.kind !== 'customer' && actor.kind !== 'worker') {
    throw new AppError('FORBIDDEN', 'only a customer or worker may upload media', 403);
  }
  return actor.userId;
}

function actorUserId(actor: Principal): string | null {
  return actor.kind === 'system' ? null : actor.userId;
}

function requireOwner(actor: Principal, asset: MediaRecord): void {
  if (actorUserId(actor) !== asset.ownerUserId) {
    // Do not reveal whether the asset exists for a different owner.
    throw mediaNotFound();
  }
}

function requirePermission(actor: Principal, permission: AdminPermission): void {
  if (!hasPermission(actor, permission)) {
    throw new AppError('FORBIDDEN', `missing permission: ${permission}`, 403);
  }
}

function assertExpectedVersion(version: number): void {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new AppError('INVALID_VERSION', 'version must be a positive integer', 400);
  }
  if (version !== MEDIA_VERSION) {
    throw new AppError('STALE_VERSION', 'media version is stale', 409);
  }
}

function assertUploadRequest(body: CreateUploadDto): void {
  if (!isSupportedContentType(body.contentType)) {
    throw new AppError('UNSUPPORTED_CONTENT_TYPE', 'content type is not allowed', 400);
  }
  if (!Number.isSafeInteger(body.byteSize) || body.byteSize < 1 || body.byteSize > MAX_MEDIA_BYTES) {
    throw new AppError('INVALID_BYTE_SIZE', 'byte size is outside the allowed range', 400);
  }
  if (!/^[a-f0-9]{64}$/.test(body.checksumSha256)) {
    throw new AppError('INVALID_CHECKSUM', 'checksum must be a lowercase sha256 hex digest', 400);
  }
}

/**
 * Unpredictable, server-chosen key: a random 32-byte token under the private
 * quarantine prefix. The client never supplies any part of it.
 */
export function buildObjectKey(mediaId: string): string {
  return `quarantine/${mediaId}/${randomBytes(32).toString('base64url')}`;
}

function mediaNotFound(): AppError {
  return new AppError('MEDIA_NOT_FOUND', 'media asset not found', 404);
}

function storageUnavailable(): AppError {
  return new AppError('STORAGE_UNAVAILABLE', 'object storage is temporarily unavailable', 503);
}

function toAsset(record: MediaRecord): MediaAssetDto {
  return {
    id: record.id,
    ownerId: record.ownerUserId,
    // The DTO does not offer `avatar` even though the table allows it; rows
    // created through this API can only have the three contractual purposes.
    purpose: record.purpose as MediaAssetDto['purpose'],
    status: record.status as MediaAssetDto['status'],
    contentType: record.contentType as MediaAssetDto['contentType'],
    byteSize: record.byteSize,
    checksumSha256: record.checksumSha256 ?? '',
    readyAt: record.readyAt ? record.readyAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    version: MEDIA_VERSION,
  };
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIST_LIMIT;
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.trunc(limit)));
}

function encodeCursor(value: { createdAt: string; id: string }): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const createdAt = record['createdAt'];
    const id = record['id'];
    if (typeof createdAt !== 'string' || typeof id !== 'string') return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}
