#!/usr/bin/env tsx
/**
 * Creates/refreshes the migrator and runtime database roles and their grants.
 * Run as the database owner after migrations, before deploying the API.
 *
 *   ADMIN_DATABASE_URL=postgresql://postgres@host:5432/hs \
 *   MIGRATOR_DB_ROLE=hs_migrator RUNTIME_DB_ROLE=hs_runtime \
 *   tsx scripts/db/apply-roles.ts
 *
 * The runtime role gets DML only, no DDL, and no UPDATE/DELETE on append-only
 * audit/history tables. Passwords are never set here: IAM/Secrets Manager
 * supplies credentials for the created roles.
 */
import {
  applyRoleGrants,
  createDatabase,
} from '../../packages/backend/src/database/index.js';

const ADMIN_URL = process.env.ADMIN_DATABASE_URL ?? process.env.DATABASE_URL;
const MIGRATOR = process.env.MIGRATOR_DB_ROLE ?? 'hs_migrator';
const RUNTIME = process.env.RUNTIME_DB_ROLE ?? 'hs_runtime';

async function main(): Promise<void> {
  if (!ADMIN_URL) {
    throw new Error('ADMIN_DATABASE_URL (or DATABASE_URL) is required');
  }
  const handle = createDatabase({ connectionString: ADMIN_URL, applicationName: 'hs-roles' });
  try {
    await applyRoleGrants(handle.db, { migratorRole: MIGRATOR, runtimeRole: RUNTIME });
    console.log(`applied grants: ${MIGRATOR} (DDL) / ${RUNTIME} (DML, append-only enforced)`);
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error(`apply-roles failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
