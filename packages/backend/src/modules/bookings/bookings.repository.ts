import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface BookingRecord {
  readonly id: string;
  readonly jobId: string;
  readonly quoteId: string;
  readonly customerId: string;
  readonly workerId: string;
  /** Worker-profile id is `workerId`; the actor carries this user id. */
  readonly workerUserId: string;
  readonly status: string;
  readonly currency: string;
  readonly amountMinor: string;
  readonly scheduledStart: Date;
  readonly scheduledEnd: Date;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly startedAt: Date | null;
  readonly completedAt: Date | null;
  readonly cancelledAt: Date | null;
}

export interface BookingLock {
  readonly id: string;
  readonly jobId: string;
  readonly customerId: string;
  readonly workerId: string;
  readonly workerUserId: string;
  readonly status: string;
  readonly version: number;
  readonly scheduledStart: Date;
  readonly scheduledEnd: Date;
  readonly currency: string;
  readonly amountMinor: string;
}

export interface BookingListFilter {
  readonly status?: string;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

const BOOKING_SELECT = sql`
  SELECT b.id,
         b.job_id AS "jobId",
         b.quote_id AS "quoteId",
         b.customer_id AS "customerId",
         b.worker_id AS "workerId",
         p.user_id AS "workerUserId",
         b.status,
         b.currency,
         b.amount_minor::text AS "amountMinor",
         b.scheduled_start AS "scheduledStart",
         b.scheduled_end AS "scheduledEnd",
         b.version,
         b.created_at AS "createdAt",
         b.updated_at AS "updatedAt",
         (
           SELECT min(h.created_at) FROM booking_status_history h
           WHERE h.booking_id = b.id AND h.to_status = 'in_progress'
         ) AS "startedAt",
         (
           SELECT min(h.created_at) FROM booking_status_history h
           WHERE h.booking_id = b.id AND h.to_status = 'completed'
         ) AS "completedAt",
         (
           SELECT min(h.created_at) FROM booking_status_history h
           WHERE h.booking_id = b.id AND h.to_status = 'cancelled'
         ) AS "cancelledAt"
  FROM bookings b
  JOIN worker_profiles p ON p.id = b.worker_id
`;

@Injectable()
export class BookingsRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findById(id: string): Promise<BookingRecord | null> {
    const result = await sql<BookingRecord>`
      ${BOOKING_SELECT}
      WHERE b.id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async listForParticipant(
    userId: string,
    filter: BookingListFilter,
  ): Promise<readonly BookingRecord[]> {
    const status = filter.status ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<BookingRecord>`
      ${BOOKING_SELECT}
      WHERE (b.customer_id = ${userId} OR p.user_id = ${userId})
        AND (${status}::text IS NULL OR b.status = ${status}::text)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (b.created_at, b.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY b.created_at DESC, b.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }

  async lockById(trx: Transaction<DB>, id: string): Promise<BookingLock | null> {
    const result = await sql<BookingLock>`
      SELECT b.id,
             b.job_id AS "jobId",
             b.customer_id AS "customerId",
             b.worker_id AS "workerId",
             p.user_id AS "workerUserId",
             b.status,
             b.version,
             b.scheduled_start AS "scheduledStart",
             b.scheduled_end AS "scheduledEnd",
             b.currency,
             b.amount_minor::text AS "amountMinor"
      FROM bookings b
      JOIN worker_profiles p ON p.id = b.worker_id
      WHERE b.id = ${id}
      FOR UPDATE OF b
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async setStatus(
    trx: Transaction<DB>,
    id: string,
    expectedVersion: number,
    fromStatus: string,
    toStatus: string,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE bookings
      SET status = ${toStatus}, version = version + 1
      WHERE id = ${id}
        AND version = ${expectedVersion}
        AND status = ${fromStatus}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async appendHistory(
    trx: Transaction<DB>,
    entry: {
      bookingId: string;
      fromStatus: string | null;
      toStatus: string;
      actorUserId: string | null;
      reason: string | null;
    },
  ): Promise<void> {
    await trx
      .insertInto('booking_status_history')
      .values({
        booking_id: entry.bookingId,
        from_status: entry.fromStatus,
        to_status: entry.toStatus,
        actor_user_id: entry.actorUserId,
        reason: entry.reason,
      })
      .execute();
  }

  async history(
    bookingId: string,
  ): Promise<readonly { fromStatus: string | null; toStatus: string; reason: string | null; createdAt: Date }[]> {
    const result = await sql<{
      fromStatus: string | null;
      toStatus: string;
      reason: string | null;
      createdAt: Date;
    }>`
      SELECT from_status AS "fromStatus",
             to_status AS "toStatus",
             reason,
             created_at AS "createdAt"
      FROM booking_status_history
      WHERE booking_id = ${bookingId}
      ORDER BY created_at ASC, id ASC
    `.execute(this.db);
    return result.rows;
  }
}
