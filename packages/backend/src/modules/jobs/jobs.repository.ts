import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface JobRecord {
  readonly id: string;
  readonly customerId: string;
  readonly serviceId: string;
  readonly status: string;
  /** Encoded title + description; see `JobsService` for the mapping. */
  readonly description: string;
  readonly requirements: unknown;
  /** Encoded address parts; see `JobsService` for the mapping. */
  readonly addressLine: string;
  readonly scheduleStart: Date | null;
  readonly scheduleEnd: Date | null;
  readonly currency: string;
  readonly budgetMinor: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly latitude: number;
  readonly longitude: number;
  readonly quoteCount: number;
  readonly acceptedQuoteId: string | null;
  readonly bookedWorkerUserId: string | null;
}

export interface JobListFilter {
  readonly status?: string;
  readonly serviceId?: string;
  readonly scheduledAfter?: string;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

export interface AdminJobListFilter {
  readonly status?: string;
  readonly customerId?: string;
  readonly query?: string;
  readonly cursor?: { readonly createdAt: string; readonly id: string };
  readonly limit: number;
}

export interface JobInsert {
  readonly customerId: string;
  readonly serviceId: string;
  readonly description: string;
  readonly requirements: Record<string, string>;
  readonly addressLine: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly scheduleStart: string;
  readonly scheduleEnd: string | null;
  readonly currency: string;
  readonly budgetMinor: string | null;
}

export interface JobUpdate {
  readonly description?: string;
  readonly requirements?: Record<string, string>;
  readonly scheduleStart?: string;
  readonly scheduleEnd?: string | null;
}

export interface JobLock {
  readonly id: string;
  readonly customerId: string;
  readonly status: string;
  readonly version: number;
}

const JOB_SELECT = sql`
  SELECT j.id,
         j.customer_id AS "customerId",
         j.service_id AS "serviceId",
         j.status,
         j.description,
         j.requirements,
         j.address_line AS "addressLine",
         j.schedule_start AS "scheduleStart",
         j.schedule_end AS "scheduleEnd",
         j.currency,
         j.budget_minor AS "budgetMinor",
         j.version,
         j.created_at AS "createdAt",
         j.updated_at AS "updatedAt",
         ST_Y(j.location::geometry) AS latitude,
         ST_X(j.location::geometry) AS longitude,
         (
           SELECT count(*)::int FROM quotes q
           WHERE q.job_id = j.id AND q.status IN ('submitted', 'accepted')
         ) AS "quoteCount",
         (
           SELECT q.id FROM quotes q
           WHERE q.job_id = j.id AND q.status = 'accepted'
           LIMIT 1
         ) AS "acceptedQuoteId",
         (
           SELECT p.user_id
           FROM bookings b
           JOIN worker_profiles p ON p.id = b.worker_id
           WHERE b.job_id = j.id AND b.status <> 'cancelled'
           LIMIT 1
         ) AS "bookedWorkerUserId"
  FROM jobs j
`;

@Injectable()
export class JobsRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async insert(trx: Transaction<DB>, input: JobInsert): Promise<string> {
    const result = await sql<{ id: string }>`
      INSERT INTO jobs (
        customer_id, service_id, status, description, requirements,
        location, address_line, schedule_start, schedule_end, currency, budget_minor
      )
      VALUES (
        ${input.customerId}, ${input.serviceId}, 'open', ${input.description},
        ${JSON.stringify(input.requirements)}::jsonb,
        ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326)::geography,
        ${input.addressLine},
        ${input.scheduleStart}::timestamptz,
        ${input.scheduleEnd}::timestamptz,
        ${input.currency}, ${input.budgetMinor}::bigint
      )
      RETURNING id
    `.execute(trx);
    return result.rows[0]!.id;
  }

  async findById(id: string): Promise<JobRecord | null> {
    const result = await sql<JobRecord>`
      ${JOB_SELECT}
      WHERE j.id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Locks one job row for an ownership/state check followed by a write. */
  async lockById(trx: Transaction<DB>, id: string): Promise<JobLock | null> {
    const result = await sql<JobLock>`
      SELECT id,
             customer_id AS "customerId",
             status,
             version
      FROM jobs
      WHERE id = ${id}
      FOR UPDATE
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async update(
    trx: Transaction<DB>,
    id: string,
    expectedVersion: number,
    changes: JobUpdate,
  ): Promise<boolean> {
    const description = changes.description ?? null;
    const requirements =
      changes.requirements === undefined ? null : JSON.stringify(changes.requirements);
    const scheduleStart = changes.scheduleStart ?? null;
    const replaceScheduleEnd = changes.scheduleEnd !== undefined;
    const scheduleEnd = changes.scheduleEnd ?? null;

    const result = await sql<{ id: string }>`
      UPDATE jobs
      SET description = COALESCE(${description}::text, description),
          requirements = COALESCE(${requirements}::jsonb, requirements),
          schedule_start = COALESCE(${scheduleStart}::timestamptz, schedule_start),
          schedule_end = CASE
            WHEN ${replaceScheduleEnd} THEN ${scheduleEnd}::timestamptz
            ELSE schedule_end
          END,
          version = version + 1
      WHERE id = ${id} AND version = ${expectedVersion}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async setStatus(
    trx: Transaction<DB>,
    id: string,
    expectedVersion: number,
    status: string,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE jobs
      SET status = ${status}, version = version + 1
      WHERE id = ${id} AND version = ${expectedVersion}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async appendHistory(
    trx: Transaction<DB>,
    entry: {
      jobId: string;
      fromStatus: string | null;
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

  /** Own jobs plus jobs with a live booking assigned to the caller. */
  async listForParticipant(
    userId: string,
    filter: JobListFilter,
  ): Promise<readonly JobRecord[]> {
    const status = filter.status ?? null;
    const serviceId = filter.serviceId ?? null;
    const scheduledAfter = filter.scheduledAfter ?? null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<JobRecord>`
      ${JOB_SELECT}
      WHERE (
          j.customer_id = ${userId}
          OR EXISTS (
            SELECT 1
            FROM bookings b
            JOIN worker_profiles p ON p.id = b.worker_id
            WHERE b.job_id = j.id
              AND b.status <> 'cancelled'
              AND p.user_id = ${userId}
          )
        )
        AND (${status}::text IS NULL OR j.status = ${status})
        AND (${serviceId}::uuid IS NULL OR j.service_id = ${serviceId}::uuid)
        AND (${scheduledAfter}::timestamptz IS NULL OR j.schedule_start >= ${scheduledAfter}::timestamptz)
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (j.created_at, j.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }

  async listForAdmin(filter: AdminJobListFilter): Promise<readonly JobRecord[]> {
    const status = filter.status ?? null;
    const customerId = filter.customerId ?? null;
    const pattern = filter.query ? `%${filter.query.replace(/[%_\\]/g, '\\$&')}%` : null;
    const cursorAt = filter.cursor?.createdAt ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<JobRecord>`
      ${JOB_SELECT}
      WHERE (${status}::text IS NULL OR j.status = ${status})
        AND (${customerId}::uuid IS NULL OR j.customer_id = ${customerId}::uuid)
        AND (${pattern}::text IS NULL OR j.description ILIKE ${pattern})
        AND (
          ${cursorAt}::timestamptz IS NULL
          OR (j.created_at, j.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }
}
