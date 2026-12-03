#!/usr/bin/env tsx
/**
 * Creates a disposable local database and applies all migrations.
 * Requires the PostgreSQL/PostGIS server to be running and the bootstrap user
 * to have CREATEDB. Never touches staging or production.
 *
 *   ADMIN_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/postgres \
 *   LOCAL_DATABASE_NAME=hs_local tsx scripts/db/setup-local.ts
 */
import {
  createDatabase,
  migrateToLatest,
} from '../../packages/backend/src/database/index.js';

const ADMIN_URL =
  process.env.ADMIN_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/postgres';
const NAME = process.env.LOCAL_DATABASE_NAME ?? 'hs_local';

async function main(): Promise<void> {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(NAME)) {
    throw new Error(`invalid local database name: ${NAME}`);
  }
  const admin = createDatabase({ connectionString: ADMIN_URL, applicationName: 'hs-setup' });
  let databaseUrl: string;
  try {
    const exists = await admin.pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [NAME]);
    if (exists.rowCount === 0) {
      await admin.pool.query(`CREATE DATABASE ${NAME}`);
      console.log(`created database ${NAME}`);
    } else {
      console.log(`database ${NAME} already exists`);
    }
    const url = new URL(ADMIN_URL);
    url.pathname = `/${NAME}`;
    databaseUrl = url.toString();
  } finally {
    await admin.close();
  }

  const target = createDatabase({ connectionString: databaseUrl, applicationName: 'hs-setup' });
  try {
    const report = await migrateToLatest(target.db);
    console.log(`applied ${report.applied.length} migration(s) to ${NAME}`);
  } finally {
    await target.close();
  }
  console.log(`DATABASE_URL=${databaseUrl}`);
}

main().catch((error: unknown) => {
  console.error(`setup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
