import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface QuoteLineItemRecord {
  readonly id: string;
  readonly quoteId: string;
  readonly description: string;
  readonly quantity: number;
  readonly unitAmountMinor: string;
  readonly amountMinor: string;
  readonly sortOrder: number;
}

export interface QuoteRecord {
  readonly id: string;
  readonly jobId: string;
  readonly workerId: string;
  readonly workerUserId: string;
  readonly status: string;
  readonly currency: string;
  readonly totalMinor: string;
  readonly expiresAt: Date;
  readonly submittedAt: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly lineItems: readonly QuoteLineItemRecord[];
}

export interface QuoteJobRecord {
  readonly id: string;
  readonly customerId: string;
  readonly serviceId: string;
  readonly status: string;
  readonly description: string;
  readonly scheduleStart: Date | null;
  readonly scheduleEnd: Date | null;
  readonly currency: string;
  readonly budgetMinor: string | null;
  readonly version: number;
}

/** Locked quote row used by acceptance; contains no line-item totals. */
export interface QuoteLock {
  readonly id: string;
  readonly jobId: string;
  readonly workerId: string;
  readonly workerUserId: string;
  readonly status: string;
  readonly currency: string;
  readonly totalMinor: string;
  readonly expiresAt: Date;
  readonly submittedAt: Date | null;
  readonly version: number;
}

export interface QuoteLineItemInput {
  readonly description: string;
  readonly quantity: number;
  readonly unitAmountMinor: string;
  readonly amountMinor: string;
}

export interface QuoteInsert {
  readonly jobId: string;
  readonly workerId: string;
  readonly currency: string;
  readonly totalMinor: string;
  readonly expiresAt: string;
  readonly lineItems: readonly QuoteLineItemInput[];
}

export interface QuoteListFilter {
  readonly status?: string;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

export interface AdminQuoteListFilter {
  readonly status?: string;
  readonly jobId?: string;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

export interface BookingInsert {
  readonly id: string;
  readonly jobId: string;
  readonly quoteId: string;
  readonly customerId: string;
  readonly workerId: string;
  readonly currency: string;
  readonly amountMinor: string;
  readonly scheduledStart: string;
  readonly scheduledEnd: string;
}

const QUOTE_SELECT = sql`
  SELECT q.id,
         q.job_id AS "jobId",
         q.worker_id AS "workerId",
         p.user_id AS "workerUserId",
         q.status,
         q.currency,
         q.total_minor::text AS "totalMinor",
         q.expires_at AS "expiresAt",
         q.submitted_at AS "submittedAt",
         q.version,
         q.created_at AS "createdAt",
         q.updated_at AS "updatedAt"
  FROM quotes q
  JOIN worker_profiles p ON p.id = q.worker_id
`;

interface QuoteRow {
  id: string;
  jobId: string;
  workerId: string;
  workerUserId: string;
  status: string;
  currency: string;
  totalMinor: string;
  expiresAt: Date;
  submittedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

interface LineItemRow {
  id: string;
  quoteId: string;
  description: string;
  quantity: number;
  unitAmountMinor: string;
  amountMinor: string;
  sortOrder: number;
}

@Injectable()
export class QuotesRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findWorkerProfile(
    userId: string,
  ): Promise<{ workerId: string; verificationStatus: string } | null> {
    const result = await sql<{ workerId: string; verificationStatus: string }>`
      SELECT id AS "workerId", verification_status AS "verificationStatus"
      FROM worker_profiles
      WHERE user_id = ${userId}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** A quote requires the worker to have accepted this job's opportunity. */
  async findAcceptedOpportunity(
    jobId: string,
    workerId: string,
  ): Promise<{ id: string; status: string } | null> {
    const result = await sql<{ id: string; status: string }>`
      SELECT id, status
      FROM opportunities
      WHERE job_id = ${jobId} AND worker_id = ${workerId}
    `.execute(this.db);
    if (result.rows[0]?.status !== 'accepted') return null;
    return result.rows[0];
  }

  async findJob(id: string): Promise<QuoteJobRecord | null> {
    const result = await sql<QuoteJobRecord>`
      SELECT id,
             customer_id AS "customerId",
             service_id AS "serviceId",
             status,
             description,
             schedule_start AS "scheduleStart",
             schedule_end AS "scheduleEnd",
             currency,
             budget_minor AS "budgetMinor",
             version
      FROM jobs
      WHERE id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Acceptance serializes on this row; every competing writer locks it too. */
  async lockJob(
    trx: Transaction<DB>,
    id: string,
  ): Promise<QuoteJobRecord | null> {
    const result = await sql<QuoteJobRecord>`
      SELECT id,
             customer_id AS "customerId",
             service_id AS "serviceId",
             status,
             description,
             schedule_start AS "scheduleStart",
             schedule_end AS "scheduleEnd",
             currency,
             budget_minor AS "budgetMinor",
             version
      FROM jobs
      WHERE id = ${id}
      FOR UPDATE
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async lockById(trx: Transaction<DB>, id: string): Promise<QuoteLock | null> {
    const result = await sql<QuoteLock>`
      SELECT q.id,
             q.job_id AS "jobId",
             q.worker_id AS "workerId",
             p.user_id AS "workerUserId",
             q.status,
             q.currency,
             q.total_minor::text AS "totalMinor",
             q.expires_at AS "expiresAt",
             q.submitted_at AS "submittedAt",
             q.version
      FROM quotes q
      JOIN worker_profiles p ON p.id = q.worker_id
      WHERE q.id = ${id}
      FOR UPDATE OF q
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async findById(id: string): Promise<QuoteRecord | null> {
    const row = await sql<QuoteRow>`
      ${QUOTE_SELECT}
      WHERE q.id = ${id}
    `.execute(this.db);
    const record = row.rows[0];
    if (!record) return null;
    return { ...record, lineItems: await this.lineItems([record.id]) };
  }

  async findByJobAndWorker(jobId: string, workerId: string): Promise<QuoteRecord | null> {
    const row = await sql<QuoteRow>`
      ${QUOTE_SELECT}
      WHERE q.job_id = ${jobId} AND q.worker_id = ${workerId}
    `.execute(this.db);
    const record = row.rows[0];
    if (!record) return null;
    return { ...record, lineItems: await this.lineItems([record.id]) };
  }

  /** Server-side total from immutable line items; never a client value. */
  async sumLineItems(
    trx: Transaction<DB>,
    quoteId: string,
  ): Promise<{ totalMinor: string; itemCount: number }> {
    const result = await sql<{ totalMinor: string; itemCount: number }>`
      SELECT COALESCE(sum(amount_minor), 0)::text AS "totalMinor",
             count(*)::int AS "itemCount"
      FROM quote_line_items
      WHERE quote_id = ${quoteId}
    `.execute(trx);
    return result.rows[0] ?? { totalMinor: '0', itemCount: 0 };
  }

  async hasLineItemMismatch(trx: Transaction<DB>, quoteId: string): Promise<boolean> {
    const result = await sql<{ mismatched: number }>`
      SELECT count(*)::int AS mismatched
      FROM quote_line_items
      WHERE quote_id = ${quoteId}
        AND amount_minor <> quantity::bigint * unit_amount_minor
    `.execute(trx);
    return (result.rows[0]?.mismatched ?? 0) > 0;
  }

  /**
   * Creates or replaces a draft. The `WHERE quotes.status = 'draft'` guard
   * makes a submitted quote immutable: the conflict update is skipped and no
   * row is returned, which the service reports as a conflict.
   */
  async upsertDraft(
    trx: Transaction<DB>,
    input: QuoteInsert,
  ): Promise<{ id: string; version: number } | null> {
    const result = await sql<{ id: string; version: number }>`
      INSERT INTO quotes (job_id, worker_id, status, currency, total_minor, expires_at)
      VALUES (
        ${input.jobId}, ${input.workerId}, 'draft', ${input.currency},
        ${input.totalMinor}::bigint, ${input.expiresAt}::timestamptz
      )
      ON CONFLICT (job_id, worker_id) DO UPDATE
      SET currency = EXCLUDED.currency,
          total_minor = EXCLUDED.total_minor,
          expires_at = EXCLUDED.expires_at,
          version = quotes.version + 1,
          updated_at = now()
      WHERE quotes.status = 'draft'
      RETURNING id, version
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async replaceLineItems(
    trx: Transaction<DB>,
    quoteId: string,
    items: readonly QuoteLineItemInput[],
  ): Promise<void> {
    await trx.deleteFrom('quote_line_items').where('quote_id', '=', quoteId).execute();
    if (items.length === 0) return;
    await trx
      .insertInto('quote_line_items')
      .values(
        items.map((item, index) => ({
          quote_id: quoteId,
          description: item.description,
          quantity: item.quantity,
          unit_amount_minor: item.unitAmountMinor,
          amount_minor: item.amountMinor,
          sort_order: index,
        })),
      )
      .execute();
  }

  async submit(
    trx: Transaction<DB>,
    id: string,
    expectedVersion: number,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE quotes
      SET status = 'submitted', submitted_at = now(), version = version + 1
      WHERE id = ${id} AND version = ${expectedVersion} AND status = 'draft'
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async setStatus(
    trx: Transaction<DB>,
    id: string,
    expectedVersion: number,
    fromStatus: string,
    toStatus: string,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE quotes
      SET status = ${toStatus}, version = version + 1
      WHERE id = ${id}
        AND version = ${expectedVersion}
        AND status = ${fromStatus}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async acceptOne(
    trx: Transaction<DB>,
    id: string,
    expectedVersion: number,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE quotes
      SET status = 'accepted', version = version + 1
      WHERE id = ${id} AND version = ${expectedVersion} AND status = 'submitted'
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  /**
   * Locks the competing submitted quotes in id order before superseding them,
   * so two acceptances on the same job cannot deadlock or leave a second
   * submitted quote behind.
   */
  async lockCompetingSubmitted(
    trx: Transaction<DB>,
    jobId: string,
    quoteId: string,
  ): Promise<
    readonly {
      id: string;
      jobId: string;
      version: number;
      workerId: string;
      currency: string;
      totalMinor: string;
      expiresAt: Date;
    }[]
  > {
    const result = await sql<{
      id: string;
      jobId: string;
      version: number;
      workerId: string;
      currency: string;
      totalMinor: string;
      expiresAt: Date;
    }>`
      SELECT id,
             job_id AS "jobId",
             version,
             worker_id AS "workerId",
             currency,
             total_minor::text AS "totalMinor",
             expires_at AS "expiresAt"
      FROM quotes
      WHERE job_id = ${jobId} AND status = 'submitted' AND id <> ${quoteId}
      ORDER BY id
      FOR UPDATE
    `.execute(trx);
    return result.rows;
  }

  async supersede(trx: Transaction<DB>, jobId: string, keepQuoteId: string): Promise<number> {
    const result = await sql<{ id: string }>`
      UPDATE quotes
      SET status = 'superseded', version = version + 1
      WHERE job_id = ${jobId} AND id <> ${keepQuoteId} AND status = 'submitted'
      RETURNING id
    `.execute(trx);
    return result.rows.length;
  }

  async setJobBooked(
    trx: Transaction<DB>,
    jobId: string,
    expectedVersion: number,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE jobs
      SET status = 'booked', version = version + 1
      WHERE id = ${jobId}
        AND version = ${expectedVersion}
        AND status = 'awaiting_quote_selection'
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async insertBooking(trx: Transaction<DB>, input: BookingInsert): Promise<string> {
    const result = await sql<{ id: string }>`
      INSERT INTO bookings (
        id, job_id, quote_id, customer_id, worker_id, status,
        scheduled_start, scheduled_end, currency, amount_minor
      )
      VALUES (
        ${input.id}, ${input.jobId}, ${input.quoteId}, ${input.customerId},
        ${input.workerId}, 'pending_payment',
        ${input.scheduledStart}::timestamptz, ${input.scheduledEnd}::timestamptz,
        ${input.currency}, ${input.amountMinor}::bigint
      )
      RETURNING id
    `.execute(trx);
    return result.rows[0]!.id;
  }

  async appendBookingHistory(
    trx: Transaction<DB>,
    entry: {
      bookingId: string;
      actorUserId: string | null;
      reason: string | null;
    },
  ): Promise<void> {
    await trx
      .insertInto('booking_status_history')
      .values({
        booking_id: entry.bookingId,
        from_status: null,
        to_status: 'pending_payment',
        actor_user_id: entry.actorUserId,
        reason: entry.reason,
      })
      .execute();
  }

  async appendJobHistory(
    trx: Transaction<DB>,
    entry: {
      jobId: string;
      fromStatus: string;
      toStatus: string;
      actorUserId: string | null;
      reason: string | null;
    },
  ): Promise<void> {
    await trx
      .insertInto('job_status_history')
      .values({
        job_id: entry.jobId,
        from_status: entry.fromStatus,
        to_status: entry.toStatus,
        actor_user_id: entry.actorUserId,
        reason: entry.reason,
      })
      .execute();
  }

  async listForJob(jobId: string, filter: QuoteListFilter): Promise<readonly QuoteRecord[]> {
    const status = filter.status ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<QuoteRow>`
      ${QUOTE_SELECT}
      WHERE q.job_id = ${jobId}
        AND (${status}::text IS NULL OR q.status = ${status}::text)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (q.created_at, q.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY q.created_at DESC, q.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return this.withLineItems(result.rows);
  }

  async listForWorker(workerId: string, filter: QuoteListFilter): Promise<readonly QuoteRecord[]> {
    const status = filter.status ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<QuoteRow>`
      ${QUOTE_SELECT}
      WHERE q.worker_id = ${workerId}
        AND (${status}::text IS NULL OR q.status = ${status}::text)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (q.created_at, q.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY q.created_at DESC, q.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return this.withLineItems(result.rows);
  }

  async listForAdmin(filter: AdminQuoteListFilter): Promise<readonly QuoteRecord[]> {
    const status = filter.status ?? null;
    const jobId = filter.jobId ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<QuoteRow>`
      ${QUOTE_SELECT}
      WHERE (${status}::text IS NULL OR q.status = ${status}::text)
        AND (${jobId}::uuid IS NULL OR q.job_id = ${jobId}::uuid)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (q.created_at, q.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY q.created_at DESC, q.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return this.withLineItems(result.rows);
  }

  async countSubmittedForJob(jobId: string): Promise<number> {
    const result = await sql<{ count: number }>`
      SELECT count(*)::int AS count
      FROM quotes
      WHERE job_id = ${jobId} AND status = 'submitted'
    `.execute(this.db);
    return result.rows[0]?.count ?? 0;
  }

  async expireDue(
    trx: Transaction<DB>,
    at: string,
  ): Promise<readonly { id: string; jobId: string; workerId: string }[]> {
    const result = await sql<{ id: string; jobId: string; workerId: string }>`
      UPDATE quotes
      SET status = 'expired', version = version + 1
      WHERE status = 'submitted' AND expires_at <= ${at}::timestamptz
      RETURNING id, job_id AS "jobId", worker_id AS "workerId"
    `.execute(trx);
    return result.rows;
  }

  private async withLineItems(rows: readonly QuoteRow[]): Promise<readonly QuoteRecord[]> {
    if (rows.length === 0) return [];
    const items = await this.lineItems(rows.map((row) => row.id));
    const grouped = new Map<string, QuoteLineItemRecord[]>();
    for (const item of items) {
      const existing = grouped.get(item.quoteId);
      if (existing) existing.push(item);
      else grouped.set(item.quoteId, [item]);
    }
    return rows.map((row) => ({ ...row, lineItems: grouped.get(row.id) ?? [] }));
  }

  private async lineItems(quoteIds: readonly string[]): Promise<readonly QuoteLineItemRecord[]> {
    if (quoteIds.length === 0) return [];
    const result = await sql<LineItemRow>`
      SELECT id,
             quote_id AS "quoteId",
             description,
             quantity,
             unit_amount_minor::text AS "unitAmountMinor",
             amount_minor::text AS "amountMinor",
             sort_order AS "sortOrder"
      FROM quote_line_items
      WHERE quote_id = ANY(${quoteIds}::uuid[])
      ORDER BY sort_order ASC, id ASC
    `.execute(this.db);
    return result.rows.map((row) => ({
      id: row.id,
      quoteId: row.quoteId,
      description: row.description,
      quantity: row.quantity,
      unitAmountMinor: row.unitAmountMinor,
      amountMinor: row.amountMinor,
      sortOrder: row.sortOrder,
    }));
  }
}
