// R02-M: regenerate the API client and fail if the committed output differs.
// This never passes vacuously: generator errors fail loudly, missing output is
// recreated, and the comparison uses file bytes rather than git state so it is
// meaningful in a dirty working tree as well as in CI.
// Round 4 repoints the source document at the Nest OpenAPI output.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIRS = ['packages/api-client/src/generated'];
const FILES = ['packages/api-client/openapi/openapi.json'];

function snapshot(): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const dir of DIRS) {
    const abs = join(ROOT, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      const rel = join(dir, name);
      out.set(rel, readFileSync(join(ROOT, rel), 'utf8'));
    }
  }
  for (const file of FILES) {
    const abs = join(ROOT, file);
    out.set(file, existsSync(abs) ? readFileSync(abs, 'utf8') : null);
  }
  return out;
}

const before = snapshot();

try {
  execSync('tsx packages/api-client/openapi/generate.ts', { cwd: ROOT, stdio: 'inherit' });
} catch {
  console.error('check-generated: client regeneration failed');
  process.exit(1);
}

const after = snapshot();
const changed: string[] = [];

for (const [file, previous] of before) {
  const current = after.get(file) ?? null;
  if (previous !== current) changed.push(file);
}
for (const file of after.keys()) {
  if (!before.has(file)) changed.push(`${file} (new file)`);
}
if (changed.length === 0 && (before.size === 0 || after.size === 0)) {
  console.error('check-generated: no generated files found; refusing to pass');
  process.exit(1);
}

if (changed.length > 0) {
  console.error('check-generated: generated output is stale or missing:');
  for (const file of changed) console.error(`- ${file}`);
  console.error('Regenerate with the command above and commit the result.');
  process.exit(1);
}

console.log(`check-generated ok — ${after.size} generated file(s) match the OpenAPI source`);
