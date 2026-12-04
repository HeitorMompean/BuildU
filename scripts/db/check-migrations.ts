#!/usr/bin/env tsx
/**
 * Fails when migrations are non-contiguous, duplicated, or changed after being
 * recorded. Merged migrations are immutable; add a new expand/contract
 * migration instead of editing one.
 *
 *   tsx scripts/db/check-migrations.ts
 *   tsx scripts/db/check-migrations.ts --update   # after adding a new migration
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  buildManifest,
  validateMigrations,
  type MigrationManifest,
} from '../../packages/backend/src/database/index.js';

const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../packages/backend/src/database/migrations', import.meta.url),
);
const MANIFEST = fileURLToPath(new URL('./migration-manifest.json', import.meta.url));

function main(): void {
  if (process.argv.includes('--update')) {
    const manifest = buildManifest(MIGRATIONS_DIR);
    writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`wrote ${MANIFEST} with ${manifest.migrations.length} migrations`);
    return;
  }

  if (!existsSync(MANIFEST)) {
    console.error(`missing ${MANIFEST}; run with --update after reviewing the migrations`);
    process.exitCode = 1;
    return;
  }
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as MigrationManifest;
  const issues = validateMigrations(MIGRATIONS_DIR, manifest);
  if (issues.length > 0) {
    console.error('migration validation failed:');
    for (const issue of issues) console.error(`- ${issue}`);
    process.exitCode = 1;
    return;
  }
  console.log(`${manifest.migrations.length} migrations valid; no merged migration was modified`);
}

main();
