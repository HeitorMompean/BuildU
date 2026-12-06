import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface ReviewBookingRecord {
  readonly id: string;
  readonly customerId: string;
  readonly workerUserId: string;
  readonly status: string;
  /** First transition into `completed`, or null if the booking never completed. */
  readonly completedAt: Date | null;
  /** Present when this booking already carries a dispute association. */
  readonly disputeId: string | null;
}

export interface ReviewRecord {
  readonly id: string;
  readonly bookingId: string;
  readonly reviewerUserId: string;
  readonly revieweeUserId: string;
  readonly rating: number;
  readonly comment: string | null;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly reviewerDisplayName: string | null;
  readonly workerProfileId: string | null;
}

export interface ReviewInsert {
  readonly bookingId: string;
  readonly reviewerUserId: string;
  readonly revieweeUserId: string;
  readonly rating: number;
  readonly comment: string | null;
}

export interface ReviewListFilter {
  readonly rating?: number;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

export interface AdminReviewListFilter {
  readonly status?: string;
  readonly rating?: number;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

const REVIEW_SELECT = sql`
  SELECT r.id,
         r.booking_id AS "bookingId",
         r.reviewer_user_id AS "reviewerUserId",
         r.reviewee_user_id AS "revieweeUserId",
         r.rating,
         r.comment,
         r.status,
         r.created_at AS "createdAt",
         r.updated_at AS "updatedAt",
         u.display_name AS "reviewerDisplayName",
         w.id AS "workerProfileId"
  FROM reviews r
  JOIN users u ON u.id = r.reviewer_user_id
  LEFT JOIN worker_profiles w ON w.user_id = r.reviewee_user_id
`;

/**
 * R09-C reviews.
 *
 * Uniqueness is enforced by the database (`UNIQUE (booking_id,
 * reviewer_user_id)`), not by a read-then-write check: two concurrent submits
 * cannot both succeed. Moderation is compare-and-set on `status`, because
 * migration `0013` has no `version` column and this assignment has no DB lease.
 */
@Injectable()
export class ReviewsRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findBooking(id: string): Promise<ReviewBookingRecord | null> {
    const result = await sql<ReviewBookingRecord>`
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

  async findById(id: string): Promise<ReviewRecord | null> {
    const result = await sql<ReviewRecord>`
      ${REVIEW_SELECT}
      WHERE r.id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async findReviewerReview(bookingId: string, reviewerUserId: string): Promise<{ id: string } | null> {
    const result = await sql<{ id: string }>`
      SELECT id FROM reviews
      WHERE booking_id = ${bookingId} AND reviewer_user_id = ${reviewerUserId}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Returns null when the pair already has a review; never raises 23505. */
  async insertReview(trx: Transaction<DB>, input: ReviewInsert): Promise<ReviewRecord | null> {
    const inserted = await sql<{ id: string }>`
      INSERT INTO reviews (booking_id, reviewer_user_id, reviewee_user_id, rating, comment)
      VALUES (
        ${input.bookingId}, ${input.reviewerUserId}, ${input.revieweeUserId},
        ${input.rating}, ${input.comment}
      )
      ON CONFLICT (booking_id, reviewer_user_id) DO NOTHING
      RETURNING id
    `.execute(trx);
    const row = inserted.rows[0];
    if (!row) return null;
    const result = await sql<ReviewRecord>`
      ${REVIEW_SELECT}
      WHERE r.id = ${row.id}
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async findWorkerProfile(workerProfileId: string): Promise<{ userId: string } | null> {
    const result = await sql<{ userId: string }>`
      SELECT user_id AS "userId"
      FROM worker_profiles
      WHERE id = ${workerProfileId}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Public list: hidden reviews never leave the moderation queue. */
  async listPublishedForWorker(
    workerUserId: string,
    filter: ReviewListFilter,
  ): Promise<readonly ReviewRecord[]> {
    const rating = filter.rating ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<ReviewRecord>`
      ${REVIEW_SELECT}
      WHERE r.reviewee_user_id = ${workerUserId}
        AND r.status = 'published'
        AND (${rating}::int IS NULL OR r.rating = ${rating}::int)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (r.created_at, r.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }

  /** Aggregate for the public worker page; hidden reviews are excluded. */
  async aggregateForWorker(
    workerUserId: string,
  ): Promise<{ average: number | null; count: number }> {
    const result = await sql<{ average: string | null; count: number }>`
      SELECT avg(rating)::text AS average, count(*)::int AS count
      FROM reviews
      WHERE reviewee_user_id = ${workerUserId} AND status = 'published'
    `.execute(this.db);
    const row = result.rows[0];
    return {
      average: row?.average === null || row?.average === undefined ? null : Number(row.average),
      count: row?.count ?? 0,
    };
  }

  async listForAdmin(filter: AdminReviewListFilter): Promise<readonly ReviewRecord[]> {
    const status = filter.status ?? null;
    const rating = filter.rating ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<ReviewRecord>`
      ${REVIEW_SELECT}
      WHERE (${status}::text IS NULL OR r.status = ${status}::text)
        AND (${rating}::int IS NULL OR r.rating = ${rating}::int)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (r.created_at, r.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }

  /**
   * Compare-and-set on visibility. `expectedStatus` closes the race between two
   * moderators acting on the same review.
   */
  async setStatus(
    trx: Transaction<DB>,
    id: string,
    expectedStatus: string,
    nextStatus: string,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE reviews
      SET status = ${nextStatus}
      WHERE id = ${id} AND status = ${expectedStatus}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async countPending(): Promise<number> {
    const result = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM reviews WHERE status = 'hidden'
    `.execute(this.db);
    return result.rows[0]?.count ?? 0;
  }
}
