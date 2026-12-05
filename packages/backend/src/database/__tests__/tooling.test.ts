import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildManifest, validateMigrations } from '../migration-manifest.js';
import { generateTypes } from '../typegen.js';
import { createTempDatabase, databaseAvailable, type TempDatabase } from './helpers.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
const TYPES_FILE = fileURLToPath(new URL('../types.generated.ts', import.meta.url));

let temp: TempDatabase;
let scratch: string;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_tool');
  scratch = mkdtempSync(join(tmpdir(), 'hs-migrations-'));
  cpSync(MIGRATIONS_DIR, scratch, { recursive: true });
}, 60_000);

afterAll(async () => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  await temp?.close();
});

describe('migration manifest', () => {
  // Manifest checks need no database; keep them running everywhere.
  it('accepts the committed migration set', () => {
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../../../../scripts/db/migration-manifest.json', import.meta.url)), 'utf8'),
    ) as Parameters<typeof validateMigrations>[1];
    expect(validateMigrations(MIGRATIONS_DIR, manifest)).toEqual([]);
  });

  it('detects a modified merged migration', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hs-mutate-'));
    try {
      cpSync(MIGRATIONS_DIR, dir, { recursive: true });
      const manifest = buildManifest(dir);
      writeFileSync(join(dir, '0002_identity.ts'), `${readFileSync(join(dir, '0002_identity.ts'), 'utf8')}\n// drift\n`);
      const issues = validateMigrations(dir, manifest);
      expect(issues.join('\n')).toMatch(/changed after being recorded/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects gaps, duplicates, and unlisted files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hs-gap-'));
    try {
      cpSync(MIGRATIONS_DIR, dir, { recursive: true });
      const manifest = buildManifest(dir);
      cpSync(join(dir, '0003_catalog.ts'), join(dir, '0019_gap.ts'));
      expect(validateMigrations(dir, manifest).join('\n')).toMatch(/contiguous|missing from migration manifest/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects a deleted migration still listed in the manifest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hs-del-'));
    try {
      cpSync(MIGRATIONS_DIR, dir, { recursive: true });
      const manifest = buildManifest(dir);
      unlinkSync(join(dir, '0016_core_indexes_and_policies.ts'));
      const issues = validateMigrations(dir, manifest).join('\n');
      expect(issues).toMatch(/manifest references a file that no longer exists/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!databaseAvailable)('type generation', () => {
  it('is deterministic and matches the committed types', async () => {
    const first = await generateTypes(temp.pool);
    const second = await generateTypes(temp.pool);
    expect(first).toBe(second);
    expect(first).toBe(readFileSync(TYPES_FILE, 'utf8'));
    expect(first).toContain('export interface Jobs {');
    expect(first).toContain('address_line: string;');
    expect(first).not.toContain('spatial_ref_sys');
  });
});
