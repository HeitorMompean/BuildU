import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../../modules/identity/identity.repository.js';
import { retryDelayMs, type RetryPolicy } from '../backoff.js';

export type ScheduledStatus = 'pending' | 'completed' | 'failed' | 'cancelled';

export interface ScheduledActionRow {
  readonly id: string;
  readonly kind: string;
  readonly logicalKey: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly payload: unknown;
  readonly dueAt: Date;
  readonly status: ScheduledStatus;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly leaseOwner: string | null;
  readonly leaseExpiresAt: Date | null;
  readonly completedAt: Date | null;
  readonly failedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly lastError: string | null;
}

export interface ScheduleInput {
  readonly kind: string;
  readonly logicalKey: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly payload: unknown;
  readonly dueAt: Date;
  readonly maxAttempts: number;
  readonly now: Date;
}

const ACTION_SELECT = sql`
  SELECT id,
         kind,
         logical_key      AS "logicalKey",
         aggregate_type   AS "aggregateType",
         aggregate_id     AS "aggregateId",
         payload,
         due_at           AS "dueAt",
         status,
         attempts,
         max_attempts     AS "maxAttempts",
         lease_owner      AS "leaseOwner",
         lease_expires_at AS "leaseExpiresAt",
         completed_at     AS "completedAt",
         failed_at        AS "failedAt",
         cancelled_at     AS "cancelledAt",
         last_error       AS "lastError"
  FROM scheduled_actions
`;

/**
 * `scheduled_actions.due_at` is the authoritative schedule. Every timestamp is
 * a parameter supplied by the service clock; nothing here reads `now()`.
 */
@Injectable()
export class SchedulerRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  /**
   * One action per `(kind, logical_key)`. Re-scheduling moves the due time and
   * resets attempts; a completed action is terminal and is not resurrected by
   * a duplicate schedule call.
   */
  async upsert(input: ScheduleInput): Promise<ScheduledActionRow> {
    const updated = await sql<ScheduledActionRow>`
      INSERT INTO scheduled_actions (
        kind, logical_key, aggregate_type, aggregate_id, payload, due_at, max_attempts
      )
      VALUES (
        ${input.kind}, ${input.logicalKey}, ${input.aggregateType}, ${input.aggregateId},
        ${JSON.stringify(input.payload)}::jsonb, ${input.dueAt}, ${input.maxAttempts}
      )
      ON CONFLICT (kind, logical_key) DO UPDATE
      SET payload = EXCLUDED.payload,
          due_at = EXCLUDED.due_at,
          max_attempts = EXCLUDED.max_attempts,
          status = 'pending',
          attempts = 0,
          lease_owner = NULL,
          lease_expires_at = NULL,
          completed_at = NULL,
          failed_at = NULL,
          cancelled_at = NULL,
          last_error = NULL,
          updated_at = ${input.now}
      WHERE scheduled_actions.status <> 'completed'
      RETURNING id,
                kind,
                logical_key      AS "logicalKey",
                aggregate_type   AS "aggregateType",
                aggregate_id     AS "aggregateId",
                payload,
                due_at           AS "dueAt",
                status,
                attempts,
                max_attempts     AS "maxAttempts",
                lease_owner      AS "leaseOwner",
                lease_expires_at AS "leaseExpiresAt",
                completed_at     AS "completedAt",
                failed_at        AS "failedAt",
                cancelled_at     AS "cancelledAt",
                last_error       AS "lastError"
    `.execute(this.db);
    const row = updated.rows[0];
    if (row) return row;
    const existing = await this.findByKey(input.kind, input.logicalKey);
    if (!existing) throw new Error('scheduled action upsert returned no row');
    return existing;
  }

  async findByKey(kind: string, logicalKey: string): Promise<ScheduledActionRow | null> {
    const result = await sql<ScheduledActionRow>`
      ${ACTION_SELECT} WHERE kind = ${kind} AND logical_key = ${logicalKey}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async findById(id: string): Promise<ScheduledActionRow | null> {
    const result = await sql<ScheduledActionRow>`${ACTION_SELECT} WHERE id = ${id}`.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Concurrent scans never hand the same action to two instances. */
  async claimDue(input: {
    readonly now: Date;
    readonly owner: string;
    readonly limit: number;
    readonly leaseUntil: Date;
  }): Promise<ScheduledActionRow[]> {
    const claimed = await sql<ScheduledActionRow>`
      WITH due AS (
        SELECT id
        FROM scheduled_actions
        WHERE status = 'pending'
          AND due_at <= ${input.now}
          AND (lease_expires_at IS NULL OR lease_expires_at <= ${input.now})
        ORDER BY due_at, id
        LIMIT ${input.limit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE scheduled_actions a
      SET lease_owner = ${input.owner},
          lease_expires_at = ${input.leaseUntil},
          attempts = a.attempts + 1,
          updated_at = ${input.now}
      FROM due
      WHERE a.id = due.id
      RETURNING a.id,
                a.kind,
                a.logical_key      AS "logicalKey",
                a.aggregate_type   AS "aggregateType",
                a.aggregate_id     AS "aggregateId",
                a.payload,
                a.due_at           AS "dueAt",
                a.status,
                a.attempts,
                a.max_attempts     AS "maxAttempts",
                a.lease_owner      AS "leaseOwner",
                a.lease_expires_at AS "leaseExpiresAt",
                a.completed_at     AS "completedAt",
                a.failed_at        AS "failedAt",
                a.cancelled_at     AS "cancelledAt",
                a.last_error       AS "lastError"
    `.execute(this.db);
    return claimed.rows;
  }

  async markCompleted(input: { id: string; owner: string; now: Date }): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE scheduled_actions
      SET status = 'completed',
          completed_at = ${input.now},
          lease_owner = NULL,
          lease_expires_at = NULL,
          last_error = NULL,
          updated_at = ${input.now}
      WHERE id = ${input.id}
        AND lease_owner = ${input.owner}
        AND status = 'pending'
      RETURNING id
    `.execute(this.db);
    return result.rows.length === 1;
  }

  /**
   * A failed attempt returns the action to `pending` with a backoff, or marks
   * it terminally `failed` once `max_attempts` is reached.
   */
  async markFailed(input: {
    id: string;
    owner: string;
    now: Date;
    error: string;
    policy: RetryPolicy;
  }): Promise<{ recorded: boolean; failed: boolean }> {
    return this.db.transaction().execute(async (trx) => {
      const current = await sql<{ attempts: number; maxAttempts: number }>`
        SELECT attempts, max_attempts AS "maxAttempts"
        FROM scheduled_actions
        WHERE id = ${input.id} AND lease_owner = ${input.owner} AND status = 'pending'
        FOR UPDATE
      `.execute(trx);
      const row = current.rows[0];
      if (!row) return { recorded: false, failed: false };

      const failed = row.attempts >= row.maxAttempts;
      const retryAt = new Date(input.now.getTime() + retryDelayMs(row.attempts, input.policy));
      await sql`
        UPDATE scheduled_actions
        SET status = ${failed ? 'failed' : 'pending'},
            failed_at = ${failed ? input.now : null},
            due_at = CASE WHEN ${failed} THEN due_at ELSE ${retryAt} END,
            lease_owner = NULL,
            lease_expires_at = NULL,
            last_error = ${input.error.slice(0, 2000)},
            updated_at = ${input.now}
        WHERE id = ${input.id}
      `.execute(trx);
      return { recorded: true, failed };
    });
  }

  /** Cancellation is only meaningful for pending work; terminal rows stay. */
  async cancel(input: { kind: string; logicalKey: string; now: Date }): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE scheduled_actions
      SET status = 'cancelled',
          cancelled_at = ${input.now},
          lease_owner = NULL,
          lease_expires_at = NULL,
          updated_at = ${input.now}
      WHERE kind = ${input.kind}
        AND logical_key = ${input.logicalKey}
        AND status = 'pending'
      RETURNING id
    `.execute(this.db);
    return result.rows.length === 1;
  }

  async countDue(now: Date): Promise<number> {
    const result = await sql<{ count: string }>`
      SELECT count(*)::text AS count
      FROM scheduled_actions
      WHERE status = 'pending' AND due_at <= ${now}
    `.execute(this.db);
    return Number(result.rows[0]?.count ?? '0');
  }
}
