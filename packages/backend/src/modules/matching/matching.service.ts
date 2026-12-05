import { Inject, Injectable } from '@nestjs/common';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js, so the bare specifier cannot resolve at
// runtime yet. Fixing that needs the ROOT lease; see the PR blockers.
import { hasPermission, type Principal } from '@hs/domain/src/index.js';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import type {
  AcceptOpportunityDto,
  DeclineOpportunityDto,
  OpportunityAcceptedDto,
  OpportunityDeclinedDto,
  OpportunityDto,
  OpportunityPageDto,
  OpportunityQueryDto,
} from './dto/matching.dto.js';
import { MatchingRepository, type OpportunityRecord } from './matching.repository.js';
import { RankingService } from './ranking.service.js';

const DEFAULT_LIMIT = 20;
const DEFAULT_RADIUS_METERS = 25_000;
const MIN_RADIUS_METERS = 1_000;
const MAX_RADIUS_METERS = 50_000;
const DEFAULT_OPPORTUNITY_TTL_MINUTES = 60;
const MIN_OPPORTUNITY_TTL_MINUTES = 5;
const MAX_OPPORTUNITY_TTL_MINUTES = 24 * 60;
/** Bounded fan-out: a run never creates more than this many invitations. */
const MAX_OPPORTUNITIES_PER_RUN = 50;
/**
 * `opportunities` has no version column (migration 0006), so the optimistic
 * token is derived from the lifecycle: 1 while pending, 2 once decided.
 * Adding a real column needs the DB lease (reported blocker); until then a
 * stale write is still rejected because the row is locked and the status must
 * still be `pending`.
 */
const PENDING_OPPORTUNITY_VERSION = 1;

export interface RunMatchingOptions {
  readonly radiusMeters?: number;
  readonly opportunityTtlMinutes?: number;
}

export interface MatchingRunSummary {
  readonly runId: string;
  readonly jobId: string;
  readonly radiusMeters: number;
  readonly evaluatedCount: number;
  readonly eligibleCount: number;
  readonly invited: readonly {
    readonly opportunityId: string;
    readonly workerId: string;
    readonly score: string;
    readonly distanceMeters: number;
    readonly rank: number;
    readonly reasons: readonly string[];
  }[];
  readonly rejected: readonly {
    readonly workerId: string;
    readonly reasons: readonly string[];
  }[];
}

/**
 * R06-G matching.
 *
 * Contract/schema gaps this service works around (reported in the PR):
 *
 * 1. No route triggers a matching run and no job transition to `matching`
 *    exists yet (jobs is R05-G); `runForJob` is the service a later round
 *    wires in. It accepts `open` or `matching` jobs and never changes the
 *    job status itself.
 * 2. `opportunities` has no version and no ranking-reason column, so the
 *    version is derived (see above) and reasons are returned by the run
 *    summary instead of being stored.
 * 3. `jobs` has no per-job maximum distance; the run radius is used both as
 *    the PostGIS bound and the ranking `maxDistanceKm`.
 */
@Injectable()
export class MatchingService {
  constructor(
    private readonly repo: MatchingRepository,
    private readonly ranking: RankingService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async runForJob(
    actor: Principal,
    jobId: string,
    options: RunMatchingOptions = {},
  ): Promise<MatchingRunSummary> {
    if (!hasPermission(actor, 'jobs:manage') && actor.kind !== 'system') {
      throw new AppError('FORBIDDEN', 'only an operator or the system may run matching', 403);
    }
    const radiusMeters = clampInteger(
      options.radiusMeters ?? DEFAULT_RADIUS_METERS,
      MIN_RADIUS_METERS,
      MAX_RADIUS_METERS,
    );
    const ttlMinutes = clampInteger(
      options.opportunityTtlMinutes ?? DEFAULT_OPPORTUNITY_TTL_MINUTES,
      MIN_OPPORTUNITY_TTL_MINUTES,
      MAX_OPPORTUNITY_TTL_MINUTES,
    );

    const job = await this.repo.findJob(jobId);
    if (!job) throw new AppError('JOB_NOT_FOUND', 'job not found', 404);
    if (job.status !== 'open' && job.status !== 'matching') {
      throw new AppError('JOB_NOT_MATCHABLE', 'the job is not open for matching', 409);
    }

    const candidates = await this.repo.findCandidates(jobId, radiusMeters);
    const outcome = this.ranking.evaluate(candidates, job, radiusMeters);
    const invited = outcome.ranked.slice(0, MAX_OPPORTUNITIES_PER_RUN);
    const expiresAt = new Date(this.now().getTime() + ttlMinutes * 60_000).toISOString();

    const result = await withTransaction(this.db, async (trx) => {
      const runId = await this.repo.createRun(trx, {
        jobId,
        radiusMeters,
        candidateCount: outcome.evaluated,
      });
      const created: MatchingRunSummary['invited'][number][] = [];
      for (const entry of invited) {
        const row = await this.repo.upsertOpportunity(trx, {
          jobId,
          workerId: entry.candidate.workerId,
          matchingRunId: runId,
          score: entry.score.toFixed(2),
          distanceMeters: Math.round(entry.candidate.distanceMeters),
          rank: entry.rank,
          expiresAt,
        });
        if (row === null) continue;
        created.push({
          opportunityId: row.id,
          workerId: entry.candidate.workerId,
          score: entry.score.toFixed(2),
          distanceMeters: Math.round(entry.candidate.distanceMeters),
          rank: entry.rank,
          reasons: entry.reasons,
        });
      }
      return { runId, created };
    });

    return {
      runId: result.runId,
      jobId,
      radiusMeters,
      evaluatedCount: outcome.evaluated,
      eligibleCount: outcome.ranked.length,
      invited: result.created,
      rejected: outcome.rejected.map((entry) => ({
        workerId: entry.workerId,
        reasons: entry.reasons.map(String),
      })),
    };
  }

  async listOpportunities(
    actor: Principal,
    query: OpportunityQueryDto,
  ): Promise<OpportunityPageDto> {
    if (actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a worker may list opportunities', 403);
    }
    const worker = await this.repo.findWorkerProfile(actor.userId);
    if (!worker) throw workerProfileRequired();

    const limit = clampInteger(query.limit ?? DEFAULT_LIMIT, 1, 100);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    // `listForWorker` filters on `worker_profiles.user_id`, so it takes the
    // authenticated user id, not the profile id.
    const rows = await this.repo.listForWorker(actor.userId, {
      // The contract says `open`; migration 0006 stores `pending`.
      status: query.status === undefined || query.status === 'open' ? 'pending' : query.status,
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toOpportunity),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ score: last.score, id: last.id })
          : null,
    };
  }

  async acceptOpportunity(
    actor: Principal,
    id: string,
    body: AcceptOpportunityDto,
  ): Promise<OpportunityAcceptedDto> {
    if (actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a worker may accept an opportunity', 403);
    }
    const accepted = await withTransaction(this.db, async (trx) => {
      const opportunity = await this.repo.lockById(trx, id);
      if (!opportunity) throw new AppError('OPPORTUNITY_NOT_FOUND', 'opportunity not found', 404);
      if (opportunity.workerUserId !== actor.userId) {
        throw new AppError('FORBIDDEN', 'this opportunity belongs to another worker', 403);
      }
      if (opportunity.status === 'accepted') {
        // Idempotent repeat: same end state, no duplicate event.
        return {
          opportunityId: opportunity.id,
          status: 'accepted' as const,
          acceptedAt: opportunity.updatedAt.toISOString(),
          quoteDeadlineAt: opportunity.expiresAt.toISOString(),
        };
      }
      if (opportunity.status !== 'pending') {
        throw new AppError(
          'OPPORTUNITY_NOT_PENDING',
          `the opportunity is ${opportunity.status}`,
          409,
        );
      }
      if (body.version !== PENDING_OPPORTUNITY_VERSION) throw staleOpportunityVersion();

      const at = this.now();
      if (at.getTime() >= opportunity.expiresAt.getTime()) {
        throw new AppError('OPPORTUNITY_EXPIRED', 'the opportunity has expired', 409);
      }
      const job = await this.repo.lockJob(trx, opportunity.jobId);
      if (!job) throw new AppError('JOB_NOT_FOUND', 'job not found', 404);
      if (job.status !== 'matching') {
        throw new AppError(
          'OPPORTUNITY_JOB_NOT_MATCHING',
          'the job is no longer open for matching',
          409,
        );
      }

      const changed = await this.repo.setStatus(trx, opportunity.id, 'pending', 'accepted');
      if (!changed) throw new AppError('OPPORTUNITY_NOT_PENDING', 'the opportunity changed', 409);
      await this.repo.appendEvent(trx, {
        opportunityId: opportunity.id,
        fromStatus: 'pending',
        toStatus: 'accepted',
        actorUserId: actor.userId,
        reason: null,
      });
      // Report the persisted `updated_at` so the first response and the
      // idempotent repeat both come from the database clock.
      const persisted = await this.repo.lockById(trx, opportunity.id);
      return {
        opportunityId: opportunity.id,
        status: 'accepted' as const,
        acceptedAt: (persisted?.updatedAt ?? at).toISOString(),
        quoteDeadlineAt: opportunity.expiresAt.toISOString(),
      };
    });
    return accepted;
  }

  async declineOpportunity(
    actor: Principal,
    id: string,
    body: DeclineOpportunityDto,
  ): Promise<OpportunityDeclinedDto> {
    if (actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a worker may decline an opportunity', 403);
    }
    return withTransaction(this.db, async (trx) => {
      const opportunity = await this.repo.lockById(trx, id);
      if (!opportunity) throw new AppError('OPPORTUNITY_NOT_FOUND', 'opportunity not found', 404);
      if (opportunity.workerUserId !== actor.userId) {
        throw new AppError('FORBIDDEN', 'this opportunity belongs to another worker', 403);
      }
      if (opportunity.status === 'declined') {
        return { opportunityId: opportunity.id, status: 'declined' as const };
      }
      if (opportunity.status !== 'pending') {
        throw new AppError(
          'OPPORTUNITY_NOT_PENDING',
          `the opportunity is ${opportunity.status}`,
          409,
        );
      }
      if (body.version !== PENDING_OPPORTUNITY_VERSION) throw staleOpportunityVersion();
      if (this.now().getTime() >= opportunity.expiresAt.getTime()) {
        throw new AppError('OPPORTUNITY_EXPIRED', 'the opportunity has expired', 409);
      }

      const changed = await this.repo.setStatus(trx, opportunity.id, 'pending', 'declined');
      if (!changed) throw new AppError('OPPORTUNITY_NOT_PENDING', 'the opportunity changed', 409);
      await this.repo.appendEvent(trx, {
        opportunityId: opportunity.id,
        fromStatus: 'pending',
        toStatus: 'declined',
        actorUserId: actor.userId,
        reason: body.reason ?? null,
      });
      return { opportunityId: opportunity.id, status: 'declined' as const };
    });
  }

  /** System sweep; safe to call repeatedly and returns the number expired. */
  async expireDueOpportunities(actor: Principal, at?: string): Promise<number> {
    if (actor.kind !== 'system') {
      throw new AppError('FORBIDDEN', 'only the system may expire opportunities', 403);
    }
    const cutoff = at ?? this.now().toISOString();
    return withTransaction(this.db, async (trx) => {
      const rows = await this.repo.expireDue(trx, cutoff);
      for (const row of rows) {
        await this.repo.appendEvent(trx, {
          opportunityId: row.id,
          fromStatus: 'pending',
          toStatus: 'expired',
          actorUserId: null,
          reason: 'opportunity window elapsed',
        });
      }
      return rows.length;
    });
  }
}

function workerProfileRequired(): AppError {
  return new AppError('WORKER_PROFILE_REQUIRED', 'a verified worker profile is required', 403);
}

function staleOpportunityVersion(): AppError {
  return new AppError('STALE_VERSION', 'opportunity version is stale', 409);
}

function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * Workers see a rounded area only. Two decimal degrees is roughly 1 km, which
 * is the same precision operators get from the jobs admin contract; the exact
 * point never leaves the database before a booking exists.
 */
function approximateArea(latitude: number, longitude: number): { latitude: number; longitude: number } {
  return {
    latitude: Math.round(latitude * 100) / 100,
    longitude: Math.round(longitude * 100) / 100,
  };
}

function decodeContent(stored: string): { title: string; description: string } {
  const separator = stored.indexOf('\n\n');
  if (separator >= 0) {
    return { title: stored.slice(0, separator), description: stored.slice(separator + 2) };
  }
  return { title: stored.split('\n', 1)[0] ?? stored, description: stored };
}

function toOpportunity(row: OpportunityRecord): OpportunityDto {
  const content = decodeContent(row.description);
  return {
    id: row.id,
    status: (row.status === 'pending' ? 'open' : row.status) as OpportunityDto['status'],
    job: {
      jobId: row.jobId,
      serviceId: row.serviceId,
      title: content.title,
      schedule: {
        startAt: (row.scheduleStart ?? row.createdAt).toISOString(),
        endAt: row.scheduleEnd ? row.scheduleEnd.toISOString() : null,
        flexibility: 'fixed',
      },
      approximateArea: approximateArea(row.latitude, row.longitude),
      distanceMeters: row.distanceMeters,
      budget:
        row.budgetMinor === null
          ? null
          : { amountMinor: row.budgetMinor, currency: row.currency },
    },
    rankScore: row.score,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    version: row.status === 'pending' ? PENDING_OPPORTUNITY_VERSION : PENDING_OPPORTUNITY_VERSION + 1,
  };
}

function encodeCursor(value: { score: string; id: string }): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { score: string; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const score = record['score'];
    const id = record['id'];
    if (typeof score !== 'string' || typeof id !== 'string') return null;
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(score)) return null;
    return { score, id };
  } catch {
    return null;
  }
}
