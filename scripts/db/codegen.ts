#!/usr/bin/env tsx
/**
 * Generates Kysely types from the live schema after migrations.
 *
 *   DATABASE_URL=... tsx scripts/db/codegen.ts
 *   DATABASE_URL=... tsx scripts/db/codegen.ts --check   # exit 1 on a diff
 *
 * The output is deterministic; `--check` is what CI uses to fail when a
 * migration was added without regenerating and committing the types.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  createDatabase,
  databaseConfigFromEnv,
  generateTypes,
} from '../../packages/backend/src/database/index.js';

const OUTPUT = fileURLToPath(
  new URL('../../packages/backend/src/database/types.generated.ts', import.meta.url),
);

async function main(): Promise<void> {
  const check = process.argv.includes('--check');
  const handle = createDatabase({ ...databaseConfigFromEnv(), applicationName: 'hs-codegen' });
  try {
    const generated = await generateTypes(handle.pool);
    if (check) {
      const current = readFileSync(OUTPUT, 'utf8');
      if (current !== generated) {
        console.error(
          'types.generated.ts is stale: run `DATABASE_URL=... tsx scripts/db/codegen.ts` and commit the result',
        );
        process.exitCode = 1;
        return;
      }
      console.log('types.generated.ts matches the schema');
      return;
    }
    writeFileSync(OUTPUT, generated);
    console.log(`wrote ${OUTPUT}`);
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error(`codegen failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
