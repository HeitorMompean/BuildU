import { Migrator, type Kysely, type MigrationInfo, type MigrationResult } from 'kysely';

import type { DB } from './types.js';

import * as m0001 from './migrations/0001_extensions_and_common.js';
import * as m0002 from './migrations/0002_identity.js';
import * as m0003 from './migrations/0003_catalog.js';
import * as m0004 from './migrations/0004_workers.js';
import * as m0005 from './migrations/0005_jobs.js';
import * as m0006 from './migrations/0006_matching.js';
import * as m0007 from './migrations/0007_quotes.js';
import * as m0008 from './migrations/0008_bookings.js';
import * as m0009 from './migrations/0009_payment_intents.js';
import * as m0010 from './migrations/0010_media.js';
import * as m0011 from './migrations/0011_notification_devices.js';
import * as m0012 from './migrations/0012_notifications.js';
import * as m0013 from './migrations/0013_reviews.js';
import * as m0014 from './migrations/0014_disputes.js';
import * as m0015 from './migrations/0015_audit.js';
import * as m0016 from './migrations/0016_core_indexes_and_policies.js';
import * as m0017 from './migrations/0017_outbox_and_scheduled_actions.js';
import * as m0018 from './migrations/0018_inbox_and_idempotency.js';

/**
 * Explicit map, not a directory scan: a migration only runs because it is
 * listed here, and the keys are the immutable file base names.
 */
export const migrations = {
  '0001_extensions_and_common': m0001,
  '0002_identity': m0002,
  '0003_catalog': m0003,
  '0004_workers': m0004,
  '0005_jobs': m0005,
  '0006_matching': m0006,
  '0007_quotes': m0007,
  '0008_bookings': m0008,
  '0009_payment_intents': m0009,
  '0010_media': m0010,
  '0011_notification_devices': m0011,
  '0012_notifications': m0012,
  '0013_reviews': m0013,
  '0014_disputes': m0014,
  '0015_audit': m0015,
  '0016_core_indexes_and_policies': m0016,
  '0017_outbox_and_scheduled_actions': m0017,
  '0018_inbox_and_idempotency': m0018,
};

export interface MigrateReport {
  applied: MigrationResult[];
  alreadyApplied: string[];
}

/**
 * Applies pending migrations. Running this twice is a no-op: Kysely records
 * applied migrations in `kysely_migration` and only executes new keys.
 *
 * No down migration is offered to operators. Rollback means restoring a
 * snapshot or deploying a forward, expand/contract migration.
 */
export async function migrateToLatest(db: Kysely<DB>): Promise<MigrateReport> {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  if (error) {
    const failed = results?.find((r) => r.status === 'Error');
    throw new Error(
      `migration failed${failed ? ` at ${failed.migrationName}` : ''}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  const applied = (results ?? []).filter((r) => r.status === 'Success');
  const alreadyApplied = (results ?? [])
    .filter((r) => r.status === 'NotExecuted')
    .map((r) => r.migrationName);
  return { applied, alreadyApplied };
}

export async function migrationStatus(db: Kysely<DB>): Promise<readonly MigrationInfo[]> {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  return migrator.getMigrations();
}
