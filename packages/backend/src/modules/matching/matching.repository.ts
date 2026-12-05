import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface AvailabilityRow {
  readonly dayOfWeek: number;
  readonly startMinute: number;
  readonly endMinute: number;
}

/**
 * Read model for matching. `description` uses the R05-G encoding from
 * `JobsService` (title, a blank line, then the description); this repository
 * never selects the address line or returns the exact point to a worker.
 */
export interface JobForMatching {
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
  readonly latitude: number;
  readonly longitude: number;
}

export interface CandidateRecord {
  readonly workerId: string;
  readonly workerUserId: string;
  readonly verificationStatus: string;
  readonly rating: string | null;
  readonly completedJobs: number;
  readonly maxConcurrentJobs: number;
  readonly latitude: number;
  readonly longitude: number;
  readonly radiusMeters: number;
  readonly distanceMeters: number;
  readonly activeOpportunities: number;
  readonly availability: readonly AvailabilityRow[];
}

export interface OpportunityRecord {
  readonly id: string;
  readonly jobId: string;
  readonly workerId: string;
  readonly workerUserId: string;
  readonly status: string;
  /** `numeric(6,2)` arrives as a decimal string; never parse it as money. */
  readonly score: string;
  readonly distanceMeters: number;
  readonly rank: number | null;
  readonly expiresAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly serviceId: string;
  readonly jobStatus: string;
  readonly description: string;
  readonly scheduleStart: Date | null;
  readonly scheduleEnd: Date | null;
  readonly currency: string;
  readonly budgetMinor: string | null;
  readonly latitude: number;
  readonly longitude: number;
}

export interface OpportunityListFilter {
  readonly status?: string;
  readonly cursor?: { readonly score: string; readonly id: string };
  readonly limit: number;
}

export interface OpportunityLock {
  readonly id: string;
  readonly jobId: string;
  readonly workerId: string;
  readonly workerUserId: string;
  readonly status: string;
  readonly expiresAt: Date;
  readonly updatedAt: Date;
}

export interface OpportunityInsert {
  readonly jobId: string;
  readonly workerId: string;
  readonly matchingRunId: string;
  readonly score: string;
  readonly distanceMeters: number;
  readonly rank: number;
  readonly expiresAt: string;
}

const JOB_SELECT = sql`
  SELECT j.id,
         j.customer_id AS "customerId",
         j.service_id AS "serviceId",
         j.status,
         j.description,
         j.schedule_start AS "scheduleStart",
         j.schedule_end AS "scheduleEnd",
         j.currency,
         j.budget_minor AS "budgetMinor",
         j.version,
         ST_Y(j.location::geometry) AS latitude,
         ST_X(j.location::geometry) AS longitude
  FROM jobs j
`;

const OPPORTUNITY_SELECT = sql`
  SELECT o.id,
         o.job_id AS "jobId",
         o.worker_id AS "workerId",
         p.user_id AS "workerUserId",
         o.status,
         o.score::text AS score,
         o.distance_meters AS "distanceMeters",
         o.rank,
         o.expires_at AS "expiresAt",
         o.created_at AS "createdAt",
         o.updated_at AS "updatedAt",
         j.service_id AS "serviceId",
         j.status AS "jobStatus",
         j.description,
         j.schedule_start AS "scheduleStart",
         j.schedule_end AS "scheduleEnd",
         j.currency,
         j.budget_minor AS "budgetMinor",
         ST_Y(j.location::geometry) AS latitude,
         ST_X(j.location::geometry) AS longitude
  FROM opportunities o
  JOIN worker_profiles p ON p.id = o.worker_id
  JOIN jobs j ON j.id = o.job_id
`;

@Injectable()
export class MatchingRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findJob(id: string): Promise<JobForMatching | null> {
    const result = await sql<JobForMatching>`
      ${JOB_SELECT}
      WHERE j.id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /**
   * Bounded candidate set. Geography, skills, verification, and account
   * status are filtered in SQL so the application never loads the whole
   * worker population; availability and capacity are evaluated afterwards so
   * every rejection reason is explainable and deterministic.
   *
   * The service-area centre is a coarse area, not a home address; the exact
   * job point is only used inside this query and never returned to a worker.
   */
  async findCandidates(jobId: string, radiusMeters: number): Promise<readonly CandidateRecord[]> {
    const result = await sql<CandidateRecord>`
      SELECT p.id AS "workerId",
             p.user_id AS "workerUserId",
             p.verification_status AS "verificationStatus",
             p.rating::text AS rating,
             p.completed_jobs AS "completedJobs",
             p.max_concurrent_jobs AS "maxConcurrentJobs",
             ST_Y(area.center::geometry) AS latitude,
             ST_X(area.center::geometry) AS longitude,
             area.radius_meters AS "radiusMeters",
             ST_Distance(area.center, j.location) AS "distanceMeters",
             (
               SELECT count(*)::int
               FROM opportunities o
               JOIN jobs oj ON oj.id = o.job_id
               WHERE o.worker_id = p.id
                 AND o.status IN ('pending', 'accepted')
                 AND oj.id <> j.id
                 AND oj.status NOT IN ('booked', 'closed', 'cancelled', 'expired')
             ) AS "activeOpportunities",
             COALESCE(
               (
                 SELECT jsonb_agg(
                          jsonb_build_object(
                            'dayOfWeek', w.weekday,
                            'startMinute', w.start_minute,
                            'endMinute', w.end_minute
                          ) ORDER BY w.weekday, w.start_minute
                        )
                 FROM worker_availability w
                 WHERE w.worker_id = p.id
               ),
               '[]'::jsonb
             ) AS availability
      FROM worker_profiles p
      JOIN users u ON u.id = p.user_id
      JOIN jobs j ON j.id = ${jobId}
      JOIN worker_skills sk ON sk.worker_id = p.id AND sk.service_id = j.service_id
      JOIN LATERAL (
        SELECT a.center, a.radius_meters
        FROM worker_service_areas a
        WHERE a.worker_id = p.id
        ORDER BY a.created_at DESC
        LIMIT 1
      -- Bounded by both the run radius and the worker's own service radius, so
      -- a worker who only covers 2 km is never a candidate 11 km away.
      ) area ON ST_DWithin(area.center, j.location, LEAST(${radiusMeters}, area.radius_meters))
      WHERE p.verification_status = 'verified'
        AND u.status = 'active'
      ORDER BY "distanceMeters" ASC, p.id ASC
    `.execute(this.db);
    return result.rows;
  }

  async createRun(
    trx: Transaction<DB>,
    input: { jobId: string; radiusMeters: number; candidateCount: number },
  ): Promise<string> {
    const result = await sql<{ id: string }>`
      INSERT INTO matching_runs (job_id, radius_meters, candidate_count)
      VALUES (${input.jobId}, ${input.radiusMeters}, ${input.candidateCount})
      RETURNING id
    `.execute(trx);
    return result.rows[0]!.id;
  }

  /**
   * Re-matching updates the pending row in place (unique job/worker) and
   * never resurrects an opportunity the worker already accepted or declined.
   */
  async upsertOpportunity(
    trx: Transaction<DB>,
    input: OpportunityInsert,
  ): Promise<{ id: string; status: string } | null> {
    const result = await sql<{ id: string; status: string }>`
      INSERT INTO opportunities (
        job_id, worker_id, matching_run_id, status, score,
        distance_meters, rank, expires_at
      )
      VALUES (
        ${input.jobId}, ${input.workerId}, ${input.matchingRunId}, 'pending',
        ${input.score}::numeric, ${input.distanceMeters}, ${input.rank},
        ${input.expiresAt}::timestamptz
      )
      ON CONFLICT (job_id, worker_id) DO UPDATE
      SET matching_run_id = EXCLUDED.matching_run_id,
          score = EXCLUDED.score,
          distance_meters = EXCLUDED.distance_meters,
          rank = EXCLUDED.rank,
          expires_at = EXCLUDED.expires_at,
          updated_at = now()
      WHERE opportunities.status = 'pending'
      RETURNING id, status
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async findById(id: string): Promise<OpportunityRecord | null> {
    const result = await sql<OpportunityRecord>`
      ${OPPORTUNITY_SELECT}
      WHERE o.id = ${id}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  async lockById(trx: Transaction<DB>, id: string): Promise<OpportunityLock | null> {
    const result = await sql<OpportunityLock>`
      SELECT o.id,
             o.job_id AS "jobId",
             o.worker_id AS "workerId",
             p.user_id AS "workerUserId",
             o.status,
             o.expires_at AS "expiresAt",
             o.updated_at AS "updatedAt"
      FROM opportunities o
      JOIN worker_profiles p ON p.id = o.worker_id
      WHERE o.id = ${id}
      FOR UPDATE OF o
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  /**
   * Locks the job row so an accept cannot race a job cancellation or quote
   * acceptance, both of which lock the same row before writing.
   */
  async lockJob(
    trx: Transaction<DB>,
    id: string,
  ): Promise<{ id: string; status: string; version: number; customerId: string } | null> {
    const result = await sql<{ id: string; status: string; version: number; customerId: string }>`
      SELECT id, status, version, customer_id AS "customerId"
      FROM jobs
      WHERE id = ${id}
      FOR UPDATE
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async setStatus(
    trx: Transaction<DB>,
    id: string,
    fromStatus: string,
    toStatus: string,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE opportunities
      SET status = ${toStatus}, updated_at = now()
      WHERE id = ${id} AND status = ${fromStatus}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async appendEvent(
    trx: Transaction<DB>,
    entry: {
      opportunityId: string;
      fromStatus: string | null;
      toStatus: string;
      actorUserId: string | null;
      reason: string | null;
    },
  ): Promise<void> {
    await trx
      .insertInto('opportunity_events')
      .values({
        opportunity_id: entry.opportunityId,
        from_status: entry.fromStatus,
        to_status: entry.toStatus,
        actor_user_id: entry.actorUserId,
        reason: entry.reason,
      })
      .execute();
  }

  /**
   * Keyset pagination over (score DESC, id DESC) so the same inputs always
   * produce the same order. `numeric` is compared as numeric, not text.
   */
  async listForWorker(
    workerUserId: string,
    filter: OpportunityListFilter,
  ): Promise<readonly OpportunityRecord[]> {
    const status = filter.status ?? null;
    const showExpired = status === 'expired';
    const cursorScore = filter.cursor?.score ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<OpportunityRecord>`
      ${OPPORTUNITY_SELECT}
      WHERE p.user_id = ${workerUserId}
        AND (${status}::text IS NULL OR o.status = ${status}::text)
        AND (${showExpired}::boolean OR o.status <> 'pending' OR o.expires_at > now())
        AND (
          ${cursorScore}::numeric IS NULL
          OR (o.score, o.id) < (${cursorScore}::numeric, ${cursorId}::uuid)
        )
      ORDER BY o.score DESC, o.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }

  /** Marks every pending opportunity whose window has elapsed. */
  async expireDue(
    trx: Transaction<DB>,
    at: string,
  ): Promise<readonly { id: string; jobId: string; workerId: string }[]> {
    const result = await sql<{ id: string; jobId: string; workerId: string }>`
      UPDATE opportunities
      SET status = 'expired', updated_at = now()
      WHERE status = 'pending' AND expires_at <= ${at}::timestamptz
      RETURNING id, job_id AS "jobId", worker_id AS "workerId"
    `.execute(trx);
    return result.rows;
  }

  async findOpportunityForWorker(
    jobId: string,
    workerId: string,
  ): Promise<{ id: string; status: string } | null> {
    const result = await sql<{ id: string; status: string }>`
      SELECT id, status
      FROM opportunities
      WHERE job_id = ${jobId} AND worker_id = ${workerId}
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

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
}
