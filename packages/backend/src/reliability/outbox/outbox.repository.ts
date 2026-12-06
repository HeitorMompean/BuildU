import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../../modules/identity/identity.repository.js';
import { retryDelayMs, type RetryPolicy } from '../backoff.js';

export type OutboxExecutor = Kysely<DB> | Transaction<DB>;

export interface OutboxRow {
  readonly id: string;
  readonly eventType: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly payload: unknown;
  readonly dedupeKey: string | null;
  readonly occurredAt: Date;
  readonly availableAt: Date;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly leaseOwner: string | null;
  readonly leaseExpiresAt: Date | null;
  readonly processedAt: Date | null;
  readonly abandonedAt: Date | null;
  readonly lastError: string | null;
}

export interface OutboxInsert {
  readonly eventType: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly payload: unknown;
  readonly dedupeKey: string | null;
  readonly occurredAt: Date;
  readonly availableAt: Date;
  readonly maxAttempts: number;
}

const OUTBOX_SELECT = sql`
  SELECT id,
         event_type       AS "eventType",
         aggregate_type   AS "aggregateType",
         aggregate_id     AS "aggregateId",
         payload,
         dedupe_key       AS "dedupeKey",
         occurred_at      AS "occurredAt",
         available_at     AS "availableAt",
         attempts,
         max_attempts     AS "maxAttempts",
         lease_owner      AS "leaseOwner",
         lease_expires_at AS "leaseExpiresAt",
         processed_at     AS "processedAt",
         abandoned_at     AS "abandonedAt",
         last_error       AS "lastError"
  FROM outbox_events
`;

/**
 * All SQL for the transactional outbox. Time is always a parameter so the
 * service (and tests) own the clock rather than PostgreSQL's `now()`.
 */
@Injectable()
export class OutboxRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  /**
   * Must be called with the caller's transaction so the aggregate write and
   * the event commit or roll back together. A repeated `dedupeKey` is a no-op.
   */
  async enqueue(input: OutboxInsert, trx?: Transaction<DB>): Promise<{ id: string; duplicate: boolean }> {
    const executor = trx ?? this.db;
    const rows = await sql<{ id: string }>`
      INSERT INTO outbox_events (
        event_type, aggregate_type, aggregate_id, payload, dedupe_key,
        occurred_at, available_at, max_attempts
      )
      VALUES (
        ${input.eventType}, ${input.aggregateType}, ${input.aggregateId},
        ${JSON.stringify(input.payload)}::jsonb, ${input.dedupeKey},
        ${input.occurredAt}, ${input.availableAt}, ${input.maxAttempts}
      )
      ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
      RETURNING id
    `.execute(executor);
    const inserted = rows.rows[0];
    if (inserted) return { id: inserted.id, duplicate: false };

    // Dedupe hit: the caller asked for an event that is already queued.
    const existing = await sql<{ id: string }>`
      SELECT id FROM outbox_events WHERE dedupe_key = ${input.dedupeKey}
    `.execute(executor);
    const row = existing.rows[0];
    if (!row) throw new Error('outbox dedupe conflict without a matching row');
    return { id: row.id, duplicate: true };
  }

  /**
   * Claims up to `limit` due events. `FOR UPDATE SKIP LOCKED` lets several
   * dispatchers run at once without handing the same row to two of them.
   * An expired lease is reclaimable, which is how a crash is recovered.
   */
  async claimDue(input: {
    readonly now: Date;
    readonly owner: string;
    readonly limit: number;
    readonly leaseUntil: Date;
  }): Promise<OutboxRow[]> {
    const claimed = await sql<OutboxRow>`
      WITH due AS (
        SELECT id
        FROM outbox_events
        WHERE processed_at IS NULL
          AND abandoned_at IS NULL
          AND available_at <= ${input.now}
          AND (lease_expires_at IS NULL OR lease_expires_at <= ${input.now})
        ORDER BY available_at, occurred_at, id
        LIMIT ${input.limit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE outbox_events o
      SET lease_owner = ${input.owner},
          lease_expires_at = ${input.leaseUntil},
          attempts = o.attempts + 1,
          updated_at = ${input.now}
      FROM due
      WHERE o.id = due.id
      RETURNING o.id,
                o.event_type       AS "eventType",
                o.aggregate_type   AS "aggregateType",
                o.aggregate_id     AS "aggregateId",
                o.payload,
                o.dedupe_key       AS "dedupeKey",
                o.occurred_at      AS "occurredAt",
                o.available_at     AS "availableAt",
                o.attempts,
                o.max_attempts     AS "maxAttempts",
                o.lease_owner      AS "leaseOwner",
                o.lease_expires_at AS "leaseExpiresAt",
                o.processed_at     AS "processedAt",
                o.abandoned_at     AS "abandonedAt",
                o.last_error       AS "lastError"
    `.execute(this.db);
    return claimed.rows;
  }

  /** Only the current lease holder may complete the event. */
  async markProcessed(input: { id: string; owner: string; now: Date }): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE outbox_events
      SET processed_at = ${input.now},
          last_error = NULL,
          lease_owner = NULL,
          lease_expires_at = NULL,
          updated_at = ${input.now}
      WHERE id = ${input.id}
        AND lease_owner = ${input.owner}
        AND processed_at IS NULL
        AND abandoned_at IS NULL
      RETURNING id
    `.execute(this.db);
    return result.rows.length === 1;
  }

  /**
   * Records a failed attempt. The row is re-available after the backoff, or
   * abandoned as poison once `max_attempts` is reached. Returns the outcome so
   * the caller can log/metrics without a second read.
   */
  async markFailed(input: {
    id: string;
    owner: string;
    now: Date;
    error: string;
    policy: RetryPolicy;
  }): Promise<{ recorded: boolean; abandoned: boolean }> {
    return this.db.transaction().execute(async (trx) => {
      const current = await sql<{ attempts: number; maxAttempts: number }>`
        SELECT attempts, max_attempts AS "maxAttempts"
        FROM outbox_events
        WHERE id = ${input.id}
          AND lease_owner = ${input.owner}
          AND processed_at IS NULL
          AND abandoned_at IS NULL
        FOR UPDATE
      `.execute(trx);
      const row = current.rows[0];
      if (!row) return { recorded: false, abandoned: false };

      const abandoned = row.attempts >= row.maxAttempts;
      const availableAt = new Date(input.now.getTime() + retryDelayMs(row.attempts, input.policy));
      await sql`
        UPDATE outbox_events
        SET abandoned_at = ${abandoned ? input.now : null},
            available_at = CASE WHEN ${abandoned} THEN available_at ELSE ${availableAt} END,
            lease_owner = NULL,
            lease_expires_at = NULL,
            last_error = ${input.error.slice(0, 2000)},
            updated_at = ${input.now}
        WHERE id = ${input.id}
      `.execute(trx);
      return { recorded: true, abandoned };
    });
  }

  /** Releases a lease without counting a business failure (graceful shutdown). */
  async release(input: { id: string; owner: string; now: Date }): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE outbox_events
      SET lease_owner = NULL, lease_expires_at = NULL, updated_at = ${input.now}
      WHERE id = ${input.id} AND lease_owner = ${input.owner}
      RETURNING id
    `.execute(this.db);
    return result.rows.length === 1;
  }

  async countPending(): Promise<number> {
    const result = await sql<{ count: string }>`
      SELECT count(*)::text AS count
      FROM outbox_events
      WHERE processed_at IS NULL AND abandoned_at IS NULL
    `.execute(this.db);
    return Number(result.rows[0]?.count ?? '0');
  }

  async findById(id: string): Promise<OutboxRow | null> {
    const result = await sql<OutboxRow>`${OUTBOX_SELECT} WHERE id = ${id}`.execute(this.db);
    return result.rows[0] ?? null;
  }
}
