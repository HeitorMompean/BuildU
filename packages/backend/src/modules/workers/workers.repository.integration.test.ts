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
import { WorkersRepository } from './workers.repository.js';

let temp: TempDatabase;
let base: SeededBase;
let repo: WorkersRepository;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r05_workers');
  base = await seedBase(temp.db);
  repo = new WorkersRepository(temp.db);
  await temp.db
    .insertInto('worker_skills')
    .values({ worker_id: base.workerId, service_id: base.serviceId, years_experience: 4 })
    .execute();
  await sql`
    INSERT INTO worker_service_areas (worker_id, center, radius_meters)
    VALUES (
      ${base.workerId},
      ST_SetSRID(ST_MakePoint(-0.1278, 51.5074), 4326)::geography,
      5000
    )
  `.execute(temp.db);
  await temp.db
    .insertInto('worker_availability')
    .values([
      { worker_id: base.workerId, weekday: 1, start_minute: 540, end_minute: 1020 },
      { worker_id: base.workerId, weekday: 3, start_minute: 600, end_minute: 900 },
    ])
    .execute();
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('WorkersRepository (PostGIS)', () => {
  it('reads skills, the service area and availability together', async () => {
    const worker = await repo.findByUserId(base.workerUserId);
    expect(worker).not.toBeNull();
    expect(worker?.skillIds).toEqual([base.serviceId]);
    expect(worker?.serviceArea).toMatchObject({ radiusMeters: 5000 });
    expect(worker?.serviceArea?.latitude).toBeCloseTo(51.5074, 4);
    expect(worker?.serviceArea?.longitude).toBeCloseTo(-0.1278, 4);
    expect(worker?.availability).toEqual([
      { dayOfWeek: 1, startMinute: 540, endMinute: 1020 },
      { dayOfWeek: 3, startMinute: 600, endMinute: 900 },
    ]);
    expect(worker?.ratingCount).toBe(0);
  });

  it('stores the service area as geography for radius matching', async () => {
    const near = await sql<{ count: number }>`
      SELECT count(*)::int AS count
      FROM worker_service_areas
      WHERE worker_id = ${base.workerId}
        AND ST_DWithin(
          center,
          ST_SetSRID(ST_MakePoint(-0.1285, 51.5080), 4326)::geography,
          radius_meters
        )
    `.execute(temp.db);
    expect(near.rows[0]?.count).toBe(1);

    const far = await sql<{ count: number }>`
      SELECT count(*)::int AS count
      FROM worker_service_areas
      WHERE worker_id = ${base.workerId}
        AND ST_DWithin(
          center,
          ST_SetSRID(ST_MakePoint(-0.5000, 51.9000), 4326)::geography,
          radius_meters
        )
    `.execute(temp.db);
    expect(far.rows[0]?.count).toBe(0);
  });

  it('applies optimistic versions to profile writes', async () => {
    const first = await repo.findByUserId(base.workerUserId);
    const version = first?.version ?? 1;

    const stale = await withTransaction(temp.db, (trx) =>
      repo.updateProfile(trx, base.workerId, version + 5, { displayName: 'Stale', bio: null }),
    );
    expect(stale).toBe(false);

    const applied = await withTransaction(temp.db, (trx) =>
      repo.updateProfile(trx, base.workerId, version, { displayName: 'Renamed', bio: 'Bio' }),
    );
    expect(applied).toBe(true);

    const reread = await repo.findByUserId(base.workerUserId);
    expect(reread?.displayName).toBe('Renamed');
    expect(reread?.bio).toBe('Bio');
    expect(reread?.version).toBe(version + 1);
  });

  it('replaces skills and availability atomically', async () => {
    await withTransaction(temp.db, async (trx) => {
      await repo.replaceSkills(trx, base.workerId, []);
      await repo.replaceAvailability(trx, base.workerId, [
        { dayOfWeek: 6, startMinute: 480, endMinute: 720 },
      ]);
    });
    const worker = await repo.findById(base.workerId);
    expect(worker?.skillIds).toEqual([]);
    expect(worker?.availability).toEqual([{ dayOfWeek: 6, startMinute: 480, endMinute: 720 }]);

    await withTransaction(temp.db, (trx) =>
      repo.replaceSkills(trx, base.workerId, [base.serviceId]),
    );
    const restored = await repo.findById(base.workerId);
    expect(restored?.skillIds).toEqual([base.serviceId]);
  });

  it('moves the service area to the latest centre', async () => {
    const current = await repo.findById(base.workerId);
    await withTransaction(temp.db, async (trx) => {
      const bumped = await repo.bumpVersion(trx, base.workerId, current?.version ?? 1);
      expect(bumped).toBe(true);
      await repo.replaceServiceArea(trx, base.workerId, {
        latitude: 53.4808,
        longitude: -2.2426,
        radiusMeters: 12000,
      });
    });
    const moved = await repo.findById(base.workerId);
    expect(moved?.serviceArea?.latitude).toBeCloseTo(53.4808, 4);
    expect(moved?.serviceArea?.radiusMeters).toBe(12000);
  });

  it('updates verification status only with the current version', async () => {
    const current = await repo.findById(base.workerId);
    const version = current?.version ?? 1;
    const stale = await withTransaction(temp.db, (trx) =>
      repo.updateVerificationStatus(trx, base.workerId, version + 1, 'suspended'),
    );
    expect(stale).toBe(false);

    const applied = await withTransaction(temp.db, (trx) =>
      repo.updateVerificationStatus(trx, base.workerId, version, 'suspended'),
    );
    expect(applied).toBe(true);
    const suspended = await repo.findById(base.workerId);
    expect(suspended?.verificationStatus).toBe('suspended');
    expect(suspended?.version).toBe(version + 1);

    const listed = await repo.list({ verificationStatus: 'suspended', limit: 10 });
    expect(listed.map((row) => row.id)).toContain(base.workerId);
  });
});
