import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../../modules/identity/identity.repository.js';

export interface StoredResponse {
  readonly status: number;
  readonly body: unknown;
}

export type BeginOutcome =
  | { readonly kind: 'proceed'; readonly id: string }
  | { readonly kind: 'replay'; readonly response: StoredResponse }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'in_flight' };

export interface BeginInput {
  readonly scope: string;
  readonly key: string;
  readonly fingerprint: string;
  readonly now: Date;
  readonly lockedUntil: Date;
  readonly expiresAt: Date;
}

interface KeyRow {
  readonly id: string;
  readonly requestFingerprint: string;
  readonly status: 'in_flight' | 'completed' | 'failed';
  readonly responseStatus: number | null;
  readonly responseBody: unknown;
  readonly lockedUntil: Date | null;
  readonly expiresAt: Date;
}

@Injectable()
export class IdempotencyRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  /**
   * Reserves or interprets a key in one transaction:
   * - new key -> proceed;
   * - same fingerprint + completed -> replay the stored response;
   * - different fingerprint -> conflict (never replay another request's body);
   * - in flight with a live lease -> in_flight;
   * - expired or failed -> take over, because a crashed request must be
   *   retryable and an expired record no longer owns the key.
   */
  async begin(input: BeginInput): Promise<BeginOutcome> {
    return this.db.transaction().execute(async (trx) => {
      const inserted = await sql<{ id: string }>`
        INSERT INTO idempotency_keys (
          scope, idempotency_key, request_fingerprint, status, locked_until, expires_at
        )
        VALUES (${input.scope}, ${input.key}, ${input.fingerprint}, 'in_flight', ${input.lockedUntil}, ${input.expiresAt})
        ON CONFLICT (scope, idempotency_key) DO NOTHING
        RETURNING id
      `.execute(trx);
      const fresh = inserted.rows[0];
      if (fresh) return { kind: 'proceed', id: fresh.id };

      const current = await sql<KeyRow>`
        SELECT id,
               request_fingerprint AS "requestFingerprint",
               status,
               response_status AS "responseStatus",
               response_body AS "responseBody",
               locked_until AS "lockedUntil",
               expires_at AS "expiresAt"
        FROM idempotency_keys
        WHERE scope = ${input.scope} AND idempotency_key = ${input.key}
        FOR UPDATE
      `.execute(trx);
      const row = current.rows[0];
      if (!row) throw new Error('idempotency record disappeared during begin');

      if (row.requestFingerprint !== input.fingerprint) return { kind: 'conflict' };

      const expired = row.expiresAt.getTime() <= input.now.getTime();
      if (row.status === 'completed' && !expired) {
        if (row.responseStatus === null) {
          // A completed row always has a status (CHECK constraint); if this is
          // ever reached the record is corrupt, and replaying nothing would be
          // worse than failing loudly.
          throw new Error('completed idempotency record has no response status');
        }
        return {
          kind: 'replay',
          response: { status: row.responseStatus, body: row.responseBody },
        };
      }

      if (row.status === 'in_flight' && !expired && row.lockedUntil && row.lockedUntil.getTime() > input.now.getTime()) {
        return { kind: 'in_flight' };
      }

      await sql`
        UPDATE idempotency_keys
        SET status = 'in_flight',
            request_fingerprint = ${input.fingerprint},
            response_status = NULL,
            response_body = NULL,
            locked_until = ${input.lockedUntil},
            expires_at = ${input.expiresAt},
            updated_at = ${input.now}
        WHERE id = ${row.id}
      `.execute(trx);
      return { kind: 'proceed', id: row.id };
    });
  }

  async complete(input: { id: string; response: StoredResponse; now: Date }): Promise<void> {
    await sql`
      UPDATE idempotency_keys
      SET status = 'completed',
          response_status = ${input.response.status},
          response_body = ${JSON.stringify(input.response.body)}::jsonb,
          locked_until = NULL,
          updated_at = ${input.now}
      WHERE id = ${input.id}
    `.execute(this.db);
  }

  async fail(input: { id: string; now: Date }): Promise<void> {
    await sql`
      UPDATE idempotency_keys
      SET status = 'failed', locked_until = NULL, updated_at = ${input.now}
      WHERE id = ${input.id}
    `.execute(this.db);
  }

  async find(scope: string, key: string): Promise<(KeyRow & { scope: string; key: string }) | null> {
    const result = await sql<KeyRow & { scope: string; key: string }>`
      SELECT scope,
             idempotency_key AS key,
             id,
             request_fingerprint AS "requestFingerprint",
             status,
             response_status AS "responseStatus",
             response_body AS "responseBody",
             locked_until AS "lockedUntil",
             expires_at AS "expiresAt"
      FROM idempotency_keys
      WHERE scope = ${scope} AND idempotency_key = ${key}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async purgeExpired(input: { now: Date; limit: number }): Promise<number> {
    const result = await sql<{ id: string }>`
      DELETE FROM idempotency_keys
      WHERE id IN (
        SELECT id FROM idempotency_keys
        WHERE expires_at <= ${input.now} AND status <> 'in_flight'
        ORDER BY expires_at
        LIMIT ${input.limit}
      )
      RETURNING id
    `.execute(this.db);
    return result.rows.length;
  }
}
