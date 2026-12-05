import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../../modules/identity/identity.repository.js';

export type InboxStatus = 'processing' | 'processed' | 'failed';

export interface InboxRow {
  readonly id: string;
  readonly consumer: string;
  readonly messageKey: string;
  readonly status: InboxStatus;
  readonly attempts: number;
  readonly processedAt: Date | null;
  readonly lastError: string | null;
}

export type InboxClaim =
  | { readonly kind: 'process'; readonly id: string; readonly attempts: number }
  | { readonly kind: 'duplicate'; readonly processedAt: Date }
  | { readonly kind: 'in_flight' };

@Injectable()
export class InboxRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  /**
   * Atomically decides whether this delivery is new, a duplicate of processed
   * work, currently being processed elsewhere, or a retry of failed work.
   */
  async claim(input: { consumer: string; messageKey: string; now: Date }): Promise<InboxClaim> {
    return this.db.transaction().execute(async (trx) => {
      const inserted = await sql<{ id: string }>`
        INSERT INTO inbox_messages (consumer, message_key, status, attempts, first_seen_at)
        VALUES (${input.consumer}, ${input.messageKey}, 'processing', 1, ${input.now})
        ON CONFLICT (consumer, message_key) DO NOTHING
        RETURNING id
      `.execute(trx);
      const fresh = inserted.rows[0];
      if (fresh) return { kind: 'process', id: fresh.id, attempts: 1 };

      const current = await sql<InboxRow>`
        SELECT id,
               consumer,
               message_key AS "messageKey",
               status,
               attempts,
               processed_at AS "processedAt",
               last_error AS "lastError"
        FROM inbox_messages
        WHERE consumer = ${input.consumer} AND message_key = ${input.messageKey}
        FOR UPDATE
      `.execute(trx);
      const row = current.rows[0];
      if (!row) throw new Error('inbox claim lost its row');

      if (row.status === 'processed') {
        return { kind: 'duplicate', processedAt: row.processedAt ?? input.now };
      }
      if (row.status === 'processing') {
        // SQS can redeliver while the first attempt is still running. The
        // original attempt owns the outcome; do not run the handler twice.
        return { kind: 'in_flight' };
      }

      await sql`
        UPDATE inbox_messages
        SET status = 'processing', attempts = attempts + 1, last_error = NULL, updated_at = ${input.now}
        WHERE id = ${row.id}
      `.execute(trx);
      return { kind: 'process', id: row.id, attempts: row.attempts + 1 };
    });
  }

  async markProcessed(input: { id: string; now: Date }): Promise<void> {
    await sql`
      UPDATE inbox_messages SET status = 'processed', processed_at = ${input.now}, updated_at = ${input.now}
      WHERE id = ${input.id}
    `.execute(this.db);
  }

  async markFailed(input: { id: string; now: Date; error: string }): Promise<void> {
    await sql`
      UPDATE inbox_messages SET status = 'failed', last_error = ${input.error.slice(0, 2000)}, updated_at = ${input.now}
      WHERE id = ${input.id}
    `.execute(this.db);
  }

  async find(consumer: string, messageKey: string): Promise<InboxRow | null> {
    const result = await sql<InboxRow>`
      SELECT id,
             consumer,
             message_key AS "messageKey",
             status,
             attempts,
             processed_at AS "processedAt",
             last_error AS "lastError"
      FROM inbox_messages
      WHERE consumer = ${consumer} AND message_key = ${messageKey}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async countFailed(): Promise<number> {
    const result = await sql<{ count: string }>`
      SELECT count(*)::text AS count FROM inbox_messages WHERE status = 'failed'
    `.execute(this.db);
    return Number(result.rows[0]?.count ?? '0');
  }
}
