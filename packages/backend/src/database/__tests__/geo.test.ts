import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTempDatabase, databaseAvailable, seedBase, seedJob, type SeededBase, type TempDatabase } from './helpers.js';

let temp: TempDatabase;
let base: SeededBase;
let nearJobId: string;
let mediumJobId: string;
let farJobId: string;

const ORIGIN = { lat: 40.73, lon: -73.99 };

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_geo');
  base = await seedBase(temp.db);
  nearJobId = await seedJob(temp.db, base, { ...ORIGIN, description: 'near' });
  // ~1.1 km north
  mediumJobId = await seedJob(temp.db, base, { lat: 40.74, lon: -73.99, description: 'medium' });
  // ~111 km north
  farJobId = await seedJob(temp.db, base, { lat: 41.73, lon: -73.99, description: 'far' });
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('PostGIS behaviour', () => {
  it('filters by radius and orders by real distance', async () => {
    const result = await sql<{ id: string; distance_meters: number }>`
      SELECT id,
             ST_Distance(
               location,
               ST_SetSRID(ST_MakePoint(${ORIGIN.lon}, ${ORIGIN.lat}), 4326)::geography
             )::int AS distance_meters
      FROM jobs
      WHERE ST_DWithin(
        location,
        ST_SetSRID(ST_MakePoint(${ORIGIN.lon}, ${ORIGIN.lat}), 4326)::geography,
        2000
      )
      ORDER BY distance_meters ASC
    `.execute(temp.db);

    expect(result.rows.map((row) => row.id)).toEqual([nearJobId, mediumJobId]);
    expect(result.rows[0]?.distance_meters).toBeLessThan(50);
    expect(result.rows[1]?.distance_meters).toBeGreaterThan(1000);
    expect(result.rows.map((row) => row.id)).not.toContain(farJobId);
  });

  it('uses the GiST index for the distance predicate', async () => {
    const plan = await temp.db.transaction().execute(async (trx) => {
      await sql`SET LOCAL enable_seqscan = off`.execute(trx);
      const explained = await sql<Record<string, string>>`
        EXPLAIN SELECT id FROM jobs
        WHERE ST_DWithin(
          location,
          ST_SetSRID(ST_MakePoint(${ORIGIN.lon}, ${ORIGIN.lat}), 4326)::geography,
          2000
        )
      `.execute(trx);
      return explained.rows.map((row) => Object.values(row)[0] ?? '').join('\n');
    });

    expect(plan).toContain('jobs_location_gist');
  });

  it('stores geography with SRID 4326', async () => {
    const result = await sql<{ srid: number; type: string }>`
      SELECT ST_SRID(location::geometry) AS srid,
             GeometryType(location::geometry) AS type
      FROM jobs WHERE id = ${nearJobId}
    `.execute(temp.db);
    expect(result.rows[0]?.srid).toBe(4326);
    expect(result.rows[0]?.type).toBe('POINT');
  });
});
