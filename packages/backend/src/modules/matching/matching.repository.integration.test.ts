import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { systemPrincipal, workerPrincipal } from '@hs/domain/src/index.js';
import {
  createTempDatabase,
  databaseAvailable,
  seedBase,
  type SeededBase,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { MatchingRepository } from './matching.repository.js';
import { MatchingService } from './matching.service.js';
import { RankingService } from './ranking.service.js';

let temp: TempDatabase;
let base: SeededBase;
let repo: MatchingRepository;
let service: MatchingService;

const JOB_LAT = 51.5074;
const JOB_LON = -0.1278;
const MONDAY_SCHEDULE_START = '2026-02-02T09:00:00.000Z';
const MONDAY_SCHEDULE_END = '2026-02-02T11:00:00.000Z';

interface SeededWorker {
  workerId: string;
  userId: string;
}

async function seedWorker(
  options: {
    verification?: string;
    userStatus?: string;
    lat?: number;
    lon?: number;
    radiusMeters?: number;
    skill?: boolean;
    availability?: boolean;
  } = {},
): Promise<SeededWorker> {
  const unique = Math.random().toString(36).slice(2, 8);
  const user = await temp.db
    .insertInto('users')
    .values({
      cognito_sub: `worker-${unique}`,
      email: `worker-${unique}@example.test`,
      ...(options.userStatus ? { status: options.userStatus } : {}),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const worker = await temp.db
    .insertInto('worker_profiles')
    .values({
      user_id: user.id,
      display_name: `Worker ${unique}`,
      verification_status: options.verification ?? 'verified',
      // Enough capacity that unrelated jobs in the same fixture database do
      // not push these workers over the opportunity limit.
      max_concurrent_jobs: 10,
    })
    .returning('id')
    .executeTakeFirstOrThrow();

  if (options.skill !== false) {
    await temp.db
      .insertInto('worker_skills')
      .values({ worker_id: worker.id, service_id: base.serviceId })
      .execute();
  }

  await sql`
    INSERT INTO worker_service_areas (worker_id, center, radius_meters)
    VALUES (
      ${worker.id},
      ST_SetSRID(ST_MakePoint(${options.lon ?? JOB_LON}, ${options.lat ?? JOB_LAT}), 4326)::geography,
      ${options.radiusMeters ?? 20_000}
    )
  `.execute(temp.db);

  if (options.availability !== false) {
    await temp.db
      .insertInto('worker_availability')
      .values({ worker_id: worker.id, weekday: 1, start_minute: 9 * 60, end_minute: 11 * 60 })
      .execute();
  }

  return { workerId: worker.id, userId: user.id };
}

async function seedJob(status = 'matching'): Promise<string> {
  const result = await sql<{ id: string }>`
    INSERT INTO jobs (
      customer_id, service_id, status, description, location, address_line,
      schedule_start, schedule_end, currency, budget_minor
    )
    VALUES (
      ${base.customerId}, ${base.serviceId}, ${status},
      'Fix sink\n\nMy sink leaks badly under the cabinet.',
      ST_SetSRID(ST_MakePoint(${JOB_LON}, ${JOB_LAT}), 4326)::geography,
      '1 Test Street\nFlat 2\nLondon\nSW1A 1AA',
      ${MONDAY_SCHEDULE_START}::timestamptz, ${MONDAY_SCHEDULE_END}::timestamptz,
      'GBP', 15000
    )
    RETURNING id
  `.execute(temp.db);
  return result.rows[0]!.id;
}

let nearWorker: SeededWorker;
let farWorker: SeededWorker;
let pendingWorker: SeededWorker;
let suspendedWorker: SeededWorker;
let unskilledWorker: SeededWorker;
let unavailableWorker: SeededWorker;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r06_matching');
  base = await seedBase(temp.db);
  repo = new MatchingRepository(temp.db);
  service = new MatchingService(repo, new RankingService(), temp.db);

  nearWorker = await seedWorker();
  // Routed out by the PostGIS bound: ~11 km away with a 2 km service area.
  farWorker = await seedWorker({ lat: 51.6074, radiusMeters: 2_000 });
  pendingWorker = await seedWorker({ verification: 'pending' });
  suspendedWorker = await seedWorker({ userStatus: 'suspended' });
  unskilledWorker = await seedWorker({ skill: false });
  unavailableWorker = await seedWorker({ availability: false });
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('MatchingRepository (PostGIS)', () => {
  it('selects only nearby, skilled, verified, active workers', async () => {
    const jobId = await seedJob();
    const candidates = await repo.findCandidates(jobId, 25_000);
    const ids = candidates.map((candidate) => candidate.workerId);

    expect(ids).toContain(nearWorker.workerId);
    // `seedBase`'s worker has neither a skill row nor a service area, so the
    // bounded query correctly excludes it.
    expect(ids).not.toContain(base.workerId);
    expect(ids).not.toContain(farWorker.workerId);
    expect(ids).not.toContain(pendingWorker.workerId);
    expect(ids).not.toContain(suspendedWorker.workerId);
    expect(ids).not.toContain(unskilledWorker.workerId);
    expect(ids).toContain(unavailableWorker.workerId);

    const near = candidates.find((candidate) => candidate.workerId === nearWorker.workerId);
    expect(near?.distanceMeters).toBeCloseTo(0, 0);
    expect(near?.availability).toEqual([{ dayOfWeek: 1, startMinute: 540, endMinute: 660 }]);
  });

  it('never returns private job fields to candidates', async () => {
    const jobId = await seedJob();
    const candidates = await repo.findCandidates(jobId, 25_000);
    const near = candidates.find((candidate) => candidate.workerId === nearWorker.workerId);
    expect(near).not.toHaveProperty('addressLine');
    expect(near).not.toHaveProperty('description');
  });
});

describe.skipIf(!databaseAvailable)('MatchingService runs (PostGIS)', () => {
  it('persists one run and one opportunity per eligible worker, and is idempotent on re-run', async () => {
    const jobId = await seedJob();
    const first = await service.runForJob(systemPrincipal('test'), jobId, {
      radiusMeters: 25_000,
    });

    const invited = first.invited.map((entry) => entry.workerId);
    expect(invited).toContain(nearWorker.workerId);
    expect(invited).not.toContain(farWorker.workerId);
    expect(invited).not.toContain(pendingWorker.workerId);
    expect(first.rejected.some((entry) => entry.workerId === unavailableWorker.workerId)).toBe(true);

    const rows = await temp.db
      .selectFrom('opportunities')
      .select(['id', 'worker_id', 'matching_run_id', 'status', 'distance_meters'])
      .where('job_id', '=', jobId)
      .execute();
    expect(rows).toHaveLength(first.invited.length);
    expect(new Set(rows.map((row) => row.matching_run_id)).size).toBe(1);

    const second = await service.runForJob(systemPrincipal('test'), jobId, {
      radiusMeters: 25_000,
    });
    const rerun = await temp.db
      .selectFrom('opportunities')
      .select(['id', 'matching_run_id'])
      .where('job_id', '=', jobId)
      .execute();
    expect(rerun).toHaveLength(rows.length);
    expect(rerun.find((row) => row.id === rows[0]?.id)?.matching_run_id).toBe(second.runId);
  });

  it('accepts once, repeats idempotently, and records one event', async () => {
    const jobId = await seedJob();
    const run = await service.runForJob(systemPrincipal('test'), jobId, { radiusMeters: 25_000 });
    const invitation = run.invited.find((entry) => entry.workerId === nearWorker.workerId);
    expect(invitation).toBeDefined();

    const first = await service.acceptOpportunity(
      workerPrincipal(nearWorker.userId as never),
      invitation!.opportunityId,
      { version: 1 },
    );
    expect(first.status).toBe('accepted');

    const repeat = await service.acceptOpportunity(
      workerPrincipal(nearWorker.userId as never),
      invitation!.opportunityId,
      { version: 1 },
    );
    expect(repeat.acceptedAt).toBe(first.acceptedAt);

    const events = await temp.db
      .selectFrom('opportunity_events')
      .select(['to_status'])
      .where('opportunity_id', '=', invitation!.opportunityId)
      .execute();
    expect(events).toEqual([{ to_status: 'accepted' }]);
  });

  it('rejects an accept after the job left matching', async () => {
    const jobId = await seedJob();
    const run = await service.runForJob(systemPrincipal('test'), jobId, { radiusMeters: 25_000 });
    const invitation = run.invited.find((entry) => entry.workerId === nearWorker.workerId)!;

    await sql`UPDATE jobs SET status = 'cancelled' WHERE id = ${jobId}`.execute(temp.db);
    await expect(
      service.acceptOpportunity(
        workerPrincipal(nearWorker.userId as never),
        invitation.opportunityId,
        { version: 1 },
      ),
    ).rejects.toMatchObject({ code: 'OPPORTUNITY_JOB_NOT_MATCHING' });
  });

  it('expires due opportunities and lists only the worker’s own rounded area', async () => {
    const jobId = await seedJob();
    const run = await service.runForJob(systemPrincipal('test'), jobId, { radiusMeters: 25_000 });
    const invitation = run.invited.find((entry) => entry.workerId === nearWorker.workerId)!;
    await sql`
      UPDATE opportunities
      SET expires_at = now() - interval '1 minute'
      WHERE id = ${invitation.opportunityId}
    `.execute(temp.db);

    const expired = await service.expireDueOpportunities(systemPrincipal('test'));
    expect(expired).toBeGreaterThanOrEqual(1);
    const row = await temp.db
      .selectFrom('opportunities')
      .select(['status'])
      .where('id', '=', invitation.opportunityId)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('expired');

    const page = await service.listOpportunities(
      workerPrincipal(nearWorker.userId as never),
      { status: 'expired' },
    );
    const listed = page.items.find((item) => item.id === invitation.opportunityId);
    expect(listed).toBeDefined();
    expect(listed?.job.approximateArea.latitude).toBeCloseTo(JOB_LAT, 2);
    expect(listed?.job.approximateArea.longitude).toBeCloseTo(JOB_LON, 2);
    expect(page.items.every((item) => item.status === 'expired')).toBe(true);
    expect(JSON.stringify(page)).not.toContain('1 Test Street');
  });
});
