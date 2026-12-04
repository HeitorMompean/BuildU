// Regenerates src/generated from openapi.json (Nest output from Round 4 on).
// Never hand-edit src/generated; generation is deterministic and CI verifies
// that regeneration leaves no diff.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import openapiTS, { astToString } from 'openapi-typescript';

const IN = new URL('./openapi.json', import.meta.url);
const OUT = new URL('../src/generated/types.ts', import.meta.url);

const raw = await readFile(IN, 'utf8');
JSON.parse(raw); // fail fast on invalid JSON

// openapi-typescript v7 returns an AST; stringify it ourselves so the emitted
// file is byte-stable across runs and platforms.
const ast = await openapiTS(raw);
const types = astToString(ast);
await mkdir(new URL('../src/generated/', import.meta.url), { recursive: true });
await writeFile(OUT, `// AUTO-GENERATED. Do not edit.\n${types}`);
console.log('generated src/generated/types.ts');
