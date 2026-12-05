import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createTempDatabase,
  databaseAvailable,
  seedBase,
  type SeededBase,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { withTransaction } from '../../database/transaction.js';
import { JobsRepository } from './jobs.repository.js';

let temp: TempDatabase;
let base: SeededBase;
let repo: JobsRepository;
let jobId: string;

const ORIGIN = { lat: 51.5074, lon: -0.1278 };

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r05_jobs');
  base = await seedBase(temp.db);
  repo = new JobsRepository(temp.db);
  jobId = await withTransaction(temp.db, async (trx) => {
    const id = await repo.insert(trx, {
      customerId: base.customerId,
      serviceId: base.serviceId,
      description: 'Fix sink\n\nMy sink leaks badly under the cabinet.',
      requirements: { urgency: 'today' },
      addressLine: '1 Test Street\nFlat 2\nLondon\nSW1A 1AA',
      latitude: ORIGIN.lat,
      longitude: ORIGIN.lon,
      scheduleStart: '2026-02-01T09:00:00.000Z',
      scheduleEnd: '2026-02-01T11:00:00.000Z',
      currency: 'GBP',
      budgetMinor: '15000',
    });
    await repo.appendHistory(trx, {
      jobId: id,
      fromStatus: null,
      toStatus: 'open',
      actorUserId: base.customerId,
      reason: null,
    });
    return id;
  });
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('JobsRepository (PostGIS)', () => {
  it('stores the private location as geography and reads it back', async () => {
    const job = await repo.findById(jobId);
    expect(job).not.toBeNull();
    expect(job?.status).toBe('open');
    expect(job?.version).toBe(1);
    expect(job?.currency).toBe('GBP');
    expect(job?.budgetMinor).toBe('15000');
    expect(job?.latitude).toBeCloseTo(ORIGIN.lat, 4);
    expect(job?.longitude).toBeCloseTo(ORIGIN.lon, 4);
    expect(job?.quoteCount).toBe(0);
    expect(job?.acceptedQuoteId).toBeNull();
    expect(job?.addressLine).toContain('1 Test Street');
  });

  it('records the opening status history row', async () => {
    const rows = await temp.db
      .selectFrom('job_status_history')
      .select(['from_status', 'to_status'])
      .where('job_id', '=', jobId)
      .execute();
    expect(rows).toEqual([{ from_status: null, to_status: 'open' }]);
  });

  it('finds the job only for its owner', async () => {
    const own = await repo.listForParticipant(base.customerId, { limit: 10 });
    expect(own.map((row) => row.id)).toEqual([jobId]);

    const other = await repo.listForParticipant(base.workerUserId, { limit: 10 });
    expect(other).toHaveLength(0);
  });

  it('matches nearby jobs through the geography column', async () => {
    const near = await sql<{ count: number }>`
      SELECT count(*)::int AS count
      FROM jobs
      WHERE ST_DWithin(
        location,
        ST_SetSRID(ST_MakePoint(${-0.129}, ${51.508}), 4326)::geography,
        2000
      )
    `.execute(temp.db);
    expect(near.rows[0]?.count).toBe(1);
  });

  it('applies optimistic versions to edits', async () => {
    const stale = await withTransaction(temp.db, (trx) =>
      repo.update(trx, jobId, 99, { description: 'Stale\n\nShould not be written.' }),
    );
    expect(stale).toBe(false);

    const applied = await withTransaction(temp.db, (trx) =>
      repo.update(trx, jobId, 1, {
        description: 'Fix sink\n\nUpdated description of the leak.',
        requirements: { urgency: 'this week' },
      }),
    );
    expect(applied).toBe(true);

    const reread = await repo.findById(jobId);
    expect(reread?.version).toBe(2);
    expect(reread?.description).toContain('Updated description');
    expect(reread?.requirements).toEqual({ urgency: 'this week' });
  });

  it('cancels with a version check and appends history', async () => {
    const job = await repo.findById(jobId);
    const version = job?.version ?? 2;

    const stale = await withTransaction(temp.db, (trx) =>
      repo.setStatus(trx, jobId, version + 1, 'cancelled'),
    );
    expect(stale).toBe(false);

    await withTransaction(temp.db, async (trx) => {
      const applied = await repo.setStatus(trx, jobId, version, 'cancelled');
      expect(applied).toBe(true);
      await repo.appendHistory(trx, {
        jobId,
        fromStatus: 'open',
        toStatus: 'cancelled',
        actorUserId: base.customerId,
        reason: 'found another provider',
      });
    });

    const cancelled = await repo.findById(jobId);
    expect(cancelled?.status).toBe('cancelled');
    expect(cancelled?.version).toBe(version + 1);

    const history = await temp.db
      .selectFrom('job_status_history')
      .select('to_status')
      .where('job_id', '=', jobId)
      .orderBy('created_at', 'asc')
      .execute();
    expect(history.map((row) => row.to_status)).toEqual(['open', 'cancelled']);
  });

  it('filters the admin list without touching private columns', async () => {
    const byStatus = await repo.listForAdmin({ status: 'cancelled', limit: 10 });
    expect(byStatus.map((row) => row.id)).toContain(jobId);

    const byQuery = await repo.listForAdmin({ query: 'fix sink', limit: 10 });
    expect(byQuery.map((row) => row.id)).toContain(jobId);

    const miss = await repo.listForAdmin({ query: 'no-such-job', limit: 10 });
    expect(miss).toHaveLength(0);
  });
});
