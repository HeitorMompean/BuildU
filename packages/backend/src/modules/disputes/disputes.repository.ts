import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface DisputeBookingRecord {
  readonly id: string;
  readonly customerId: string;
  readonly workerUserId: string;
  readonly status: string;
  readonly completedAt: Date | null;
  readonly disputeId: string | null;
}

export interface DisputeRecord {
  readonly id: string;
  readonly bookingId: string;
  readonly openedByUserId: string;
  readonly status: string;
  readonly reason: string;
  readonly resolutionSummary: string | null;
  readonly resolvedByUserId: string | null;
  readonly resolvedAt: Date | null;
  /** JSON note from the newest `resolved` event; holds the outcome. */
  readonly resolutionNote: string | null;
  /** The account given at intake, stored on the opening event. */
  readonly description: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  /** Number of lifecycle events; migration 0014 has no version column. */
  readonly version: number;
}

export interface EvidenceAsset {
  readonly id: string;
  readonly status: string;
  readonly purpose: string;
  readonly ownerUserId: string;
}

export interface AdminDisputeListFilter {
  readonly status?: string;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

export interface DisputeTransitionInput {
  readonly to: string;
  readonly actorUserId: string | null;
  /** Stored verbatim in `dispute_events.note` (never shown to participants). */
  readonly note: string | null;
  readonly resolution?: { readonly summary: string; readonly resolvedByUserId: string };
}

const DISPUTE_SELECT = sql`
  SELECT d.id,
         d.booking_id AS "bookingId",
         d.opened_by_user_id AS "openedByUserId",
         d.status,
         d.reason,
         d.resolution_summary AS "resolutionSummary",
         d.resolved_by_user_id AS "resolvedByUserId",
         d.resolved_at AS "resolvedAt",
         resolved.note AS "resolutionNote",
         opening.note AS description,
         d.created_at AS "createdAt",
         d.updated_at AS "updatedAt",
         (SELECT count(*)::int FROM dispute_events e WHERE e.dispute_id = d.id) AS version
  FROM disputes d
  LEFT JOIN LATERAL (
    SELECT e.note
    FROM dispute_events e
    WHERE e.dispute_id = d.id AND e.to_status = 'resolved'
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT 1
  ) resolved ON true
  LEFT JOIN LATERAL (
    SELECT e.note
    FROM dispute_events e
    WHERE e.dispute_id = d.id AND e.from_status IS NULL
    ORDER BY e.created_at ASC, e.id ASC
    LIMIT 1
  ) opening ON true
`;

/**
 * R09-C disputes.
 *
 * The schema stores the lifecycle in `dispute_events` (append-only, enforced
 * by a trigger) and has no `version` column, so the optimistic version is the
 * event count read inside the same row lock that guards the transition.
 */
@Injectable()
export class DisputesRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findBooking(id: string): Promise<DisputeBookingRecord | null> {
    const result = await sql<DisputeBookingRecord>`
      SELECT b.id,
             b.customer_id AS "customerId",
             p.user_id AS "workerUserId",
             b.status,
             (
               SELECT min(h.created_at) FROM booking_status_history h
               WHERE h.booking_id = b.id AND h.to_status = 'completed'
             ) AS "completedAt",
             b.dispute_id AS "disputeId"
      FROM bookings b
      JOIN worker_profiles p ON p.id = b.worker_id
      WHERE b.id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async lockBooking(
    trx: Transaction<DB>,
    id: string,
  ): Promise<Pick<DisputeBookingRecord, 'id' | 'status' | 'disputeId'> | null> {
    const result = await sql<{ id: string; status: string; disputeId: string | null }>`
      SELECT id, status, dispute_id AS "disputeId"
      FROM bookings
      WHERE id = ${id}
      FOR UPDATE
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async findById(id: string): Promise<DisputeRecord | null> {
    const result = await sql<DisputeRecord>`
      ${DISPUTE_SELECT}
      WHERE d.id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async findActiveForBooking(bookingId: string): Promise<{ id: string } | null> {
    const result = await sql<{ id: string }>`
      SELECT id FROM disputes
      WHERE booking_id = ${bookingId} AND status IN ('open', 'under_review')
      LIMIT 1
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async lockById(trx: Transaction<DB>, id: string): Promise<DisputeRecord | null> {
    const locked = await sql<{ id: string }>`
      SELECT id FROM disputes WHERE id = ${id} FOR UPDATE
    `.execute(trx);
    if (!locked.rows[0]) return null;
    const result = await sql<DisputeRecord>`
      ${DISPUTE_SELECT}
      WHERE d.id = ${id}
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async countEvents(executor: Kysely<DB> | Transaction<DB>, disputeId: string): Promise<number> {
    const result = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM dispute_events WHERE dispute_id = ${disputeId}
    `.execute(executor);
    return result.rows[0]?.count ?? 0;
  }

  async insertDispute(
    trx: Transaction<DB>,
    input: { readonly bookingId: string; readonly openedByUserId: string; readonly reason: string },
  ): Promise<{ id: string }> {
    const result = await sql<{ id: string }>`
      INSERT INTO disputes (booking_id, opened_by_user_id, status, reason)
      VALUES (${input.bookingId}, ${input.openedByUserId}, 'open', ${input.reason})
      RETURNING id
    `.execute(trx);
    const row = result.rows[0];
    if (!row) throw new Error('dispute insert returned no row');
    return row;
  }

  async appendEvent(
    trx: Transaction<DB>,
    input: {
      readonly disputeId: string;
      readonly fromStatus: string | null;
      readonly toStatus: string;
      readonly actorUserId: string | null;
      readonly note: string | null;
    },
  ): Promise<void> {
    await sql`
      INSERT INTO dispute_events (dispute_id, from_status, to_status, actor_user_id, note)
      VALUES (
        ${input.disputeId}, ${input.fromStatus}, ${input.toStatus},
        ${input.actorUserId}, ${input.note}
      )
    `.execute(trx);
  }

  /** The unique partial index plus this guarded update forbid two live disputes. */
  async setBookingDispute(
    trx: Transaction<DB>,
    bookingId: string,
    disputeId: string,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE bookings
      SET dispute_id = ${disputeId}
      WHERE id = ${bookingId} AND dispute_id IS NULL
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async transition(
    trx: Transaction<DB>,
    id: string,
    fromStatus: string,
    input: DisputeTransitionInput,
  ): Promise<boolean> {
    const resolution = input.resolution ?? null;
    const result = await sql<{ id: string }>`
      UPDATE disputes
      SET status = ${input.to},
          resolution_summary = ${resolution ? resolution.summary : null},
          resolved_by_user_id = ${resolution ? resolution.resolvedByUserId : null},
          resolved_at = ${resolution ? sql`now()` : null}
      WHERE id = ${id} AND status = ${fromStatus}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async findEvidenceAssets(
    ids: readonly string[],
    ownerUserId: string,
  ): Promise<readonly EvidenceAsset[]> {
    if (ids.length === 0) return [];
    const result = await sql<EvidenceAsset>`
      SELECT id, status, purpose, owner_user_id AS "ownerUserId"
      FROM media_assets
      WHERE id = ANY(${ids}::uuid[])
        AND owner_user_id = ${ownerUserId}
        AND purpose = 'dispute_evidence'
        AND status <> 'deleted'
    `.execute(this.db);
    return result.rows;
  }

  async listForAdmin(filter: AdminDisputeListFilter): Promise<readonly DisputeRecord[]> {
    const status = filter.status ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<DisputeRecord>`
      ${DISPUTE_SELECT}
      WHERE (${status}::text IS NULL OR d.status = ${status}::text)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (d.created_at, d.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }
}
