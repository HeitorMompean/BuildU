import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';

/**
 * Injection token for the process-wide Kysely handle built by
 * `database/connection.ts`. The composition root must bind it once. A global
 * symbol keeps every repository on the same provider without a new shared
 * module (out of this round's lease).
 */
export const DATABASE_CONNECTION = Symbol.for('hs.database.connection');

/**
 * Migration 0002 gives `users` no optimistic-version column, while the R04-G
 * contract exposes one. Until a migration adds it (DB lease), the local
 * version is the constant below and concurrent status changes are serialized
 * by a row lock in `IdentityService`.
 */
export const USER_VERSION = 1;

/** Rows returned to the service; never a DTO. */
export interface UserRecord {
  readonly id: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly displayName: string | null;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly roles: readonly string[];
}

export interface ConsentRecord {
  readonly id: string;
  readonly kind: string;
  readonly version: string;
  readonly grantedAt: Date;
  readonly revokedAt: Date | null;
}

export interface AuditRecord {
  readonly id: string;
  readonly actorUserId: string | null;
  readonly action: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly metadata: unknown;
  readonly requestId: string | null;
  readonly createdAt: Date;
}

export interface UserListFilter {
  readonly status?: string;
  readonly query?: string;
  readonly limit: number;
}

export interface AuditListFilter {
  readonly actorId?: string;
  readonly action?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit: number;
}

const USER_SELECT = sql`
  SELECT u.id,
         u.email,
         u.phone,
         u.display_name AS "displayName",
         u.status,
         u.created_at AS "createdAt",
         u.updated_at AS "updatedAt",
         COALESCE(
           array_agg(r.role ORDER BY r.role) FILTER (WHERE r.role IS NOT NULL),
           '{}'
         ) AS roles
  FROM users u
  LEFT JOIN user_roles r ON r.user_id = u.id
`;

@Injectable()
export class IdentityRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findById(id: string): Promise<UserRecord | null> {
    const result = await sql<UserRecord>`
      ${USER_SELECT}
      WHERE u.id = ${id}
      GROUP BY u.id
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Locks the account row so a status change is serialized across requests. */
  async lockById(trx: Transaction<DB>, id: string): Promise<UserRecord | null> {
    const locked = await sql<{ id: string }>`
      SELECT id FROM users WHERE id = ${id} FOR UPDATE
    `.execute(trx);
    if (locked.rows.length === 0) return null;
    const result = await sql<UserRecord>`
      ${USER_SELECT}
      WHERE u.id = ${id}
      GROUP BY u.id
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async updateProfile(
    trx: Transaction<DB>,
    id: string,
    changes: { displayName?: string; phone?: string | null },
  ): Promise<UserRecord> {
    const patch: Record<string, string | null> = {};
    if (changes.displayName !== undefined) patch['display_name'] = changes.displayName;
    if (changes.phone !== undefined) patch['phone'] = changes.phone;
    if (Object.keys(patch).length > 0) {
      await trx.updateTable('users').set(patch).where('id', '=', id).execute();
    }
    const result = await sql<UserRecord>`
      ${USER_SELECT}
      WHERE u.id = ${id}
      GROUP BY u.id
    `.execute(trx);
    const row = result.rows[0];
    if (!row) throw new Error(`user ${id} disappeared during update`);
    return row;
  }

  async updateStatus(trx: Transaction<DB>, id: string, status: string): Promise<UserRecord> {
    await trx.updateTable('users').set({ status }).where('id', '=', id).execute();
    const result = await sql<UserRecord>`
      ${USER_SELECT}
      WHERE u.id = ${id}
      GROUP BY u.id
    `.execute(trx);
    const row = result.rows[0];
    if (!row) throw new Error(`user ${id} disappeared during status update`);
    return row;
  }

  async list(filter: UserListFilter): Promise<readonly UserRecord[]> {
    const status = filter.status ?? null;
    const pattern = filter.query ? `${filter.query.replace(/[%_\\]/g, '\\$&')}%` : null;
    const result = await sql<UserRecord>`
      ${USER_SELECT}
      WHERE (${status}::text IS NULL OR u.status = ${status})
        AND (${pattern}::text IS NULL
             OR u.email ILIKE ${pattern}
             OR u.display_name ILIKE ${pattern})
      GROUP BY u.id
      ORDER BY u.created_at DESC, u.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }

  /** Records consent acceptance or withdrawal, replacing the current state. */
  async upsertConsent(
    trx: Transaction<DB>,
    userId: string,
    kind: string,
    documentVersion: string,
    accepted: boolean,
  ): Promise<ConsentRecord> {
    const result = await sql<ConsentRecord>`
      INSERT INTO consents (user_id, kind, version, granted_at, revoked_at)
      VALUES (${userId}, ${kind}, ${documentVersion}, now(), ${accepted ? null : sql`now()`})
      ON CONFLICT (user_id, kind, version) DO UPDATE
        SET revoked_at = CASE
              WHEN ${accepted} THEN NULL
              ELSE COALESCE(consents.revoked_at, now())
            END
      RETURNING id,
                kind,
                version,
                granted_at AS "grantedAt",
                revoked_at AS "revokedAt"
    `.execute(trx);
    const row = result.rows[0];
    if (!row) throw new Error('consent upsert returned no row');
    return row;
  }

  async listConsents(userId: string): Promise<readonly ConsentRecord[]> {
    const result = await sql<ConsentRecord>`
      SELECT id,
             kind,
             version,
             granted_at AS "grantedAt",
             revoked_at AS "revokedAt"
      FROM consents
      WHERE user_id = ${userId}
      ORDER BY kind, version
    `.execute(this.db);
    return result.rows;
  }

  async listAudit(filter: AuditListFilter): Promise<readonly AuditRecord[]> {
    const actorId = filter.actorId ?? null;
    const action = filter.action ?? null;
    const from = filter.from ?? null;
    const to = filter.to ?? null;
    const result = await sql<AuditRecord>`
      SELECT id,
             actor_user_id AS "actorUserId",
             action,
             target_type AS "targetType",
             target_id AS "targetId",
             metadata,
             request_id AS "requestId",
             created_at AS "createdAt"
      FROM audit_events
      WHERE (${actorId}::uuid IS NULL OR actor_user_id = ${actorId}::uuid)
        AND (${action}::text IS NULL OR action = ${action})
        AND (${from}::timestamptz IS NULL OR created_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR created_at <= ${to}::timestamptz)
      ORDER BY created_at DESC, id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }
}
