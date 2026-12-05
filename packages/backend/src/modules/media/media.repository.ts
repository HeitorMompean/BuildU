import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

/**
 * Persistence for `media_assets` (migration 0010) and the read-only lookups
 * needed to authorize attachments.
 *
 * The table has no optimistic-version column, so concurrency is enforced by
 * `SELECT ... FOR UPDATE` plus status predicates: a second completion or
 * moderation cannot act on a row that already moved on.
 */

export type MediaStatusValue = 'quarantine' | 'processing' | 'ready' | 'rejected' | 'deleted';
export type MediaPurposeValue = 'job_photo' | 'worker_document' | 'dispute_evidence' | 'avatar';
export type MediaContentTypeValue = 'image/jpeg' | 'image/png' | 'image/webp';

export interface MediaRecord {
  readonly id: string;
  readonly ownerUserId: string;
  readonly purpose: string;
  readonly status: string;
  readonly objectKey: string;
  readonly contentType: string;
  readonly byteSize: number;
  readonly checksumSha256: string | null;
  readonly readyAt: Date | null;
  readonly deletedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

interface MediaRow {
  id: string;
  ownerUserId: string;
  purpose: string;
  status: string;
  objectKey: string;
  contentType: string;
  byteSizeRaw: string;
  checksumSha256: string | null;
  readyAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MediaInsert {
  readonly id: string;
  readonly ownerUserId: string;
  readonly purpose: string;
  readonly objectKey: string;
  readonly contentType: string;
  readonly byteSize: number;
  readonly checksumSha256: string;
}

export interface AdminMediaFilter {
  readonly status?: string;
  readonly purpose?: string;
  readonly limit: number;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
}

export interface JobAccessRecord {
  readonly id: string;
  readonly customerId: string;
  readonly status: string;
}

export interface DisputeAccessRecord {
  readonly disputeId: string;
  readonly bookingId: string;
  readonly customerId: string;
  readonly workerUserId: string;
}

const MEDIA_SELECT = sql`
  SELECT m.id,
         m.owner_user_id AS "ownerUserId",
         m.purpose,
         m.status,
         m.object_key AS "objectKey",
         m.content_type AS "contentType",
         m.byte_size AS "byteSizeRaw",
         m.checksum_sha256 AS "checksumSha256",
         m.ready_at AS "readyAt",
         m.deleted_at AS "deletedAt",
         m.created_at AS "createdAt",
         m.updated_at AS "updatedAt"
  FROM media_assets m
`;

@Injectable()
export class MediaRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async insert(trx: Transaction<DB>, input: MediaInsert): Promise<MediaRecord> {
    const result = await sql<MediaRow>`
      INSERT INTO media_assets (
        id, owner_user_id, purpose, status, object_key, content_type,
        byte_size, checksum_sha256
      )
      VALUES (
        ${input.id}::uuid,
        ${input.ownerUserId}::uuid,
        ${input.purpose},
        'quarantine',
        ${input.objectKey},
        ${input.contentType},
        ${input.byteSize}::bigint,
        ${input.checksumSha256}
      )
      RETURNING id,
                owner_user_id AS "ownerUserId",
                purpose,
                status,
                object_key AS "objectKey",
                content_type AS "contentType",
                byte_size AS "byteSizeRaw",
                checksum_sha256 AS "checksumSha256",
                ready_at AS "readyAt",
                deleted_at AS "deletedAt",
                created_at AS "createdAt",
                updated_at AS "updatedAt"
    `.execute(trx);
    return toRecord(result.rows[0]!);
  }

  async findById(id: string): Promise<MediaRecord | null> {
    const result = await sql<MediaRow>`
      ${MEDIA_SELECT}
      WHERE m.id = ${id}::uuid
    `.execute(this.db);
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  /** Locks the asset row; every state change decides from this snapshot. */
  async lockById(trx: Transaction<DB>, id: string): Promise<MediaRecord | null> {
    const result = await sql<MediaRow>`
      ${MEDIA_SELECT}
      WHERE m.id = ${id}::uuid
      FOR UPDATE
    `.execute(trx);
    return result.rows[0] ? toRecord(result.rows[0]) : null;
  }

  async markProcessing(trx: Transaction<DB>, id: string): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE media_assets
      SET status = 'processing'
      WHERE id = ${id}::uuid AND status = 'quarantine'
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async markReady(
    trx: Transaction<DB>,
    id: string,
    details: { readonly byteSize: number; readonly checksumSha256: string },
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE media_assets
      SET status = 'ready',
          ready_at = now(),
          byte_size = ${details.byteSize}::bigint,
          checksum_sha256 = ${details.checksumSha256}
      WHERE id = ${id}::uuid AND status IN ('processing', 'quarantine', 'rejected')
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async markRejected(trx: Transaction<DB>, id: string): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE media_assets
      SET status = 'rejected',
          ready_at = NULL
      WHERE id = ${id}::uuid AND status <> 'deleted'
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async markDeleted(trx: Transaction<DB>, id: string): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE media_assets
      SET status = 'deleted',
          deleted_at = now()
      WHERE id = ${id}::uuid AND status <> 'deleted'
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async listForAdmin(filter: AdminMediaFilter): Promise<readonly MediaRecord[]> {
    const status = filter.status ?? null;
    const purpose = filter.purpose ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<MediaRow>`
      ${MEDIA_SELECT}
      WHERE (${status}::text IS NULL OR m.status = ${status})
        AND (${purpose}::text IS NULL OR m.purpose = ${purpose})
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (m.created_at, m.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows.map(toRecord);
  }

  /** Attachment checks read only the ownership facts; no private fields. */
  async findJobAccess(jobId: string): Promise<JobAccessRecord | null> {
    const result = await sql<JobAccessRecord>`
      SELECT id, customer_id AS "customerId", status
      FROM jobs
      WHERE id = ${jobId}::uuid
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async workerProfileExistsForUser(userId: string): Promise<boolean> {
    const result = await sql<{ id: string }>`
      SELECT id FROM worker_profiles WHERE user_id = ${userId}::uuid LIMIT 1
    `.execute(this.db);
    return result.rows.length === 1;
  }

  async findDisputeAccess(disputeId: string): Promise<DisputeAccessRecord | null> {
    const result = await sql<DisputeAccessRecord>`
      SELECT d.id AS "disputeId",
             b.id AS "bookingId",
             b.customer_id AS "customerId",
             p.user_id AS "workerUserId"
      FROM disputes d
      JOIN bookings b ON b.id = d.booking_id
      JOIN worker_profiles p ON p.id = b.worker_id
      WHERE d.id = ${disputeId}::uuid
    `.execute(this.db);
    return result.rows[0] ?? null;
  }
}

function toRecord(row: MediaRow): MediaRecord {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    purpose: row.purpose,
    status: row.status,
    objectKey: row.objectKey,
    contentType: row.contentType,
    byteSize: Number(row.byteSizeRaw),
    checksumSha256: row.checksumSha256,
    readyAt: row.readyAt,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
