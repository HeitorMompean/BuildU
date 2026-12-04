import { sql } from 'kysely';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyRoleGrants } from '../roles.js';
import { adminUrl, createTempDatabase, databaseAvailable, seedBase, type SeededBase, type TempDatabase } from './helpers.js';

let temp: TempDatabase;
let base: SeededBase;
let client: PoolClient;
const suffix = `${process.pid}${Date.now().toString(36)}`;
const runtimeRole = `hs_rt_${suffix}`;
const migratorRole = `hs_mig_${suffix}`;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_priv');
  base = await seedBase(temp.db);
  await applyRoleGrants(temp.db, { runtimeRole, migratorRole });
  await sql`
    INSERT INTO audit_events (actor_type, action, metadata)
    VALUES ('system', 'test.seed', '{}'::jsonb)
  `.execute(temp.db);
  client = await temp.pool.connect();
}, 90_000);

afterAll(async () => {
  client?.release();
  await temp?.close();
  const admin = new Pool({ connectionString: adminUrl() });
  try {
    for (const role of [runtimeRole, migratorRole]) {
      await admin.query(`DROP OWNED BY ${role}`).catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS ${role}`).catch(() => undefined);
    }
  } finally {
    await admin.end();
  }
});

describe.skipIf(!databaseAvailable)('database role separation', () => {
  it('runtime can read and write business tables', async () => {
    await client.query(`SET ROLE ${runtimeRole}`);
    const count = await client.query('SELECT count(*)::int AS n FROM jobs');
    expect(count.rows[0].n).toBe(0);
    await client.query('RESET ROLE');
  });

  it('runtime cannot UPDATE or DELETE audit history', async () => {
    await client.query(`SET ROLE ${runtimeRole}`);
    try {
      await expect(
        client.query(`UPDATE audit_events SET action = 'tampered'`),
      ).rejects.toThrow(/append-only|permission denied/);
      await expect(client.query('DELETE FROM audit_events')).rejects.toThrow(
        /append-only|permission denied/,
      );
    } finally {
      await client.query('RESET ROLE');
    }
  });

  it('runtime cannot run DDL', async () => {
    await client.query(`SET ROLE ${runtimeRole}`);
    try {
      await expect(client.query('CREATE TABLE runtime_probe (id int)')).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await client.query('RESET ROLE');
    }
  });

  it('migrator can run DDL', async () => {
    await client.query(`SET ROLE ${migratorRole}`);
    try {
      await client.query('CREATE TABLE migrator_probe (id int)');
      await client.query('DROP TABLE migrator_probe');
    } finally {
      await client.query('RESET ROLE');
    }
  });

  it('runtime cannot mutate append-only status history', async () => {
    const inserted = await sql<{ id: string }>`
      INSERT INTO jobs (customer_id, service_id, description, address_line, currency, location)
      VALUES (${base.customerId}, ${base.serviceId}, 'history probe', 'x', 'USD',
              ST_SetSRID(ST_MakePoint(-73.99, 40.73), 4326)::geography)
      RETURNING id
    `.execute(temp.db);
    await sql`
      INSERT INTO job_status_history (job_id, from_status, to_status)
      VALUES (${inserted.rows[0]!.id}, 'draft', 'open')
    `.execute(temp.db);

    await client.query(`SET ROLE ${runtimeRole}`);
    try {
      await expect(
        client.query("UPDATE job_status_history SET to_status = 'x'"),
      ).rejects.toThrow(/append-only|permission denied/);
    } finally {
      await client.query('RESET ROLE');
    }
  });
});
