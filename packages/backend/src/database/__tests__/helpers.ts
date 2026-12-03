import { sql } from 'kysely';
import { Pool } from 'pg';
import type { Kysely } from 'kysely';

import { createDatabase } from '../connection.js';
import { migrateToLatest } from '../migrator.js';
import type { DB } from '../types.js';

export function adminUrl(): string {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL (or DATABASE_URL) must point at a PostgreSQL/PostGIS instance',
    );
  }
  return url;
}

/** True when a real PostgreSQL/PostGIS URL is configured for this run. */
export const databaseAvailable = Boolean(
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL,
);

export interface TempDatabase {
  name: string;
  url: string;
  db: Kysely<DB>;
  pool: Pool;
  close: () => Promise<void>;
}

function databaseUrl(name: string): string {
  const url = new URL(adminUrl());
  url.pathname = `/${name}`;
  return url.toString();
}

/**
 * Creates a disposable database, applies every migration, and returns a
 * connection. The caller must close() it, which also drops the database.
 */
export async function createTempDatabase(prefix = 'hs_r03m_test'): Promise<TempDatabase> {
  const admin = new Pool({ connectionString: adminUrl() });
  const suffix = `${process.pid}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  const name = `${prefix}_${suffix}`.slice(0, 60);
  if (!/^[a-z][a-z0-9_]+$/.test(name)) throw new Error(`invalid test database name ${name}`);

  await admin.query(`CREATE DATABASE ${name}`);
  const handle = createDatabase({ connectionString: databaseUrl(name), maxConnections: 4 });
  // DROP DATABASE ... WITH (FORCE) in teardown terminates idle sockets; that
  // is expected and must not surface as an unhandled pool error.
  handle.pool.on('error', () => undefined);

  try {
    await migrateToLatest(handle.db);
  } catch (error) {
    await handle.close();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
    throw error;
  }

  return {
    name,
    url: databaseUrl(name),
    db: handle.db,
    pool: handle.pool,
    close: async () => {
      await handle.close();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

export interface SeededBase {
  categoryId: string;
  serviceId: string;
  customerId: string;
  workerUserId: string;
  workerId: string;
}

export async function seedBase(db: Kysely<DB>): Promise<SeededBase> {
  const unique = Math.random().toString(36).slice(2, 8);
  const category = await db
    .insertInto('service_categories')
    .values({ slug: `home-${unique}`, name: 'Home services' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const service = await db
    .insertInto('services')
    .values({ category_id: category.id, slug: `fence-${unique}`, name: 'Fence repair' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const customer = await db
    .insertInto('users')
    .values({ cognito_sub: `cust-${unique}`, email: `cust-${unique}@example.test` })
    .returning('id')
    .executeTakeFirstOrThrow();
  const workerUser = await db
    .insertInto('users')
    .values({ cognito_sub: `work-${unique}`, email: `work-${unique}@example.test` })
    .returning('id')
    .executeTakeFirstOrThrow();
  const worker = await db
    .insertInto('worker_profiles')
    .values({ user_id: workerUser.id, display_name: 'Worker', verification_status: 'verified' })
    .returning('id')
    .executeTakeFirstOrThrow();

  return {
    categoryId: category.id,
    serviceId: service.id,
    customerId: customer.id,
    workerUserId: workerUser.id,
    workerId: worker.id,
  };
}

export async function seedJob(
  db: Kysely<DB>,
  base: Pick<SeededBase, 'customerId' | 'serviceId'>,
  options: { lat?: number; lon?: number; description?: string } = {},
): Promise<string> {
  const lat = options.lat ?? 40.73;
  const lon = options.lon ?? -73.99;
  const result = await sql<{ id: string }>`
    INSERT INTO jobs (
      customer_id, service_id, description, status, location, address_line,
      currency, budget_minor, schedule_start, schedule_end
    )
    VALUES (
      ${base.customerId}, ${base.serviceId}, ${options.description ?? 'Build a fence'},
      'open', ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)::geography,
      '1 Test Street', 'USD', 15000,
      now() + interval '1 day', now() + interval '1 day 2 hours'
    )
    RETURNING id
  `.execute(db);
  return result.rows[0]!.id;
}
