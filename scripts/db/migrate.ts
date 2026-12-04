#!/usr/bin/env tsx
/**
 * Standalone migration task entry point (ECS one-off task in deployment).
 *
 * Usage:
 *   DATABASE_URL=postgres://migrator:...@host:5432/hs tsx scripts/db/migrate.ts
 *   DATABASE_URL=... tsx scripts/db/migrate.ts --status
 *
 * Never runs down migrations. Rollback is a snapshot restore or a forward,
 * expand/contract migration.
 */
import {
  createDatabase,
  databaseConfigFromEnv,
  migrateToLatest,
  migrationStatus,
} from '../../packages/backend/src/database/index.js';

async function main(): Promise<void> {
  const statusOnly = process.argv.includes('--status');
  const handle = createDatabase({ ...databaseConfigFromEnv(), applicationName: 'hs-migrator' });
  try {
    if (statusOnly) {
      const status = await migrationStatus(handle.db);
      for (const item of status) {
        console.log(`${item.name}: ${item.executedAt ? 'applied' : 'pending'}`);
      }
      const pending = status.filter((item) => !item.executedAt).length;
      console.log(`${status.length} migrations, ${pending} pending`);
      return;
    }
    const report = await migrateToLatest(handle.db);
    for (const result of report.applied) {
      console.log(`applied ${result.migrationName}`);
    }
    if (report.applied.length === 0) {
      console.log('no pending migrations');
    } else {
      console.log(`${report.applied.length} migration(s) applied`);
    }
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error(`migrate failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
