import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface MigrationFileEntry {
  file: string;
  sha256: string;
}

export interface MigrationManifest {
  /** Ordered by migration number. */
  migrations: MigrationFileEntry[];
}

const FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.ts$/;

export function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function listMigrationFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ts') && !name.startsWith('_'))
    .sort();
}

export function buildManifest(dir: string): MigrationManifest {
  return {
    migrations: listMigrationFiles(dir).map((file) => ({
      file,
      sha256: sha256File(join(dir, file)),
    })),
  };
}

/**
 * Returns human-readable issues. Empty array means the migration set is
 * contiguous, uniquely numbered, and byte-identical to the committed manifest.
 * A merged migration must never be edited; a new one is the only way forward.
 */
export function validateMigrations(dir: string, manifest: MigrationManifest): string[] {
  const issues: string[] = [];
  const files = listMigrationFiles(dir);
  const numbers = new Map<number, string>();

  for (const file of files) {
    const match = FILE_PATTERN.exec(file);
    if (!match) {
      issues.push(`${file}: filename must match NNNN_lower_snake_case.ts`);
      continue;
    }
    const number = Number(match[1]);
    const existing = numbers.get(number);
    if (existing) {
      issues.push(`${file}: duplicate migration number with ${existing}`);
    }
    numbers.set(number, file);
  }

  const sorted = [...numbers.keys()].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i += 1) {
    const expected = i + 1;
    const actual = sorted[i];
    if (actual !== expected) {
      issues.push(
        `migration numbering must be contiguous from 0001: expected ${String(expected).padStart(4, '0')}, found ${String(actual).padStart(4, '0')}`,
      );
      break;
    }
  }

  const entries = new Map(manifest.migrations.map((entry) => [entry.file, entry.sha256]));
  if (manifest.migrations.length !== files.length) {
    issues.push(`manifest lists ${manifest.migrations.length} migrations but ${files.length} exist`);
  }
  for (const file of files) {
    const expected = entries.get(file);
    if (!expected) {
      issues.push(`${file}: missing from migration manifest (run with --update after review)`);
      continue;
    }
    const actual = sha256File(join(dir, file));
    if (actual !== expected) {
      issues.push(
        `${file}: changed after being recorded (expected ${expected.slice(0, 12)}…, found ${actual.slice(0, 12)}…); merged migrations are immutable`,
      );
    }
  }
  for (const entry of manifest.migrations) {
    if (!files.includes(entry.file)) {
      issues.push(`${entry.file}: manifest references a file that no longer exists`);
    }
  }

  return issues;
}
