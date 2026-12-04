// R02-M: dependency audit gate for the security workflow.
//
// Runs `pnpm audit --prod --json` and fails on any high or critical advisory
// that is not explicitly accepted in scripts/verification/audit-allowlist.json.
// `--prod` is deliberate: build tooling that is never shipped to a runtime
// (Expo CLI, Metro) is still visible in the full audit but is not part of the
// deployed attack surface. Every allowlist entry carries a reason and a
// review-by date; an expired entry fails the gate until it is re-reviewed.
//
// Run: pnpm check-audit
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Severity = 'low' | 'moderate' | 'high' | 'critical';

interface Advisory {
  id?: number | string;
  module_name?: string;
  severity?: Severity;
  title?: string;
  vulnerable_versions?: string;
  findings?: { version?: string; paths?: string[] }[];
}

interface AllowEntry {
  id: number | string;
  module: string;
  severity: Severity;
  reason: string;
}

interface AllowList {
  reviewBy: string;
  note?: string;
  allow: AllowEntry[];
}

const ROOT = join(import.meta.dirname, '..', '..');
const ALLOWLIST = join(ROOT, 'scripts', 'verification', 'audit-allowlist.json');
const BLOCKING: Severity[] = ['high', 'critical'];

function fail(message: string): never {
  console.error(`check-audit: ${message}`);
  process.exit(1);
}

const audit = spawnSync('pnpm', ['audit', '--prod', '--json'], {
  cwd: ROOT,
  encoding: 'utf8',
  // `pnpm audit` exits non-zero whenever any advisory exists; that is not an
  // execution error, so only the parse result decides the outcome.
  maxBuffer: 64 * 1024 * 1024,
});

if (audit.error) fail(`could not run pnpm audit: ${audit.error.message}`);
if (audit.stderr && /ERR_PNPM|ENOENT|network|ECONN/i.test(audit.stderr)) {
  fail(`pnpm audit did not complete: ${audit.stderr.trim().split('\n')[0]}`);
}

let parsed: { advisories?: Record<string, Advisory>; metadata?: { vulnerabilities?: Record<string, number> } };
try {
  parsed = JSON.parse(audit.stdout || '{}');
} catch {
  fail('pnpm audit did not return JSON; refusing to report a passing gate');
}

const advisories = Object.values(parsed.advisories ?? {});
const severityOf = (a: Advisory): Severity => a.severity ?? 'low';
const blocking = advisories.filter((a) => BLOCKING.includes(severityOf(a)));

const allowList: AllowList = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
if (!allowList.reviewBy || !Array.isArray(allowList.allow)) {
  fail('audit-allowlist.json must contain reviewBy and allow[]');
}

const today = new Date().toISOString().slice(0, 10);
if (allowList.reviewBy < today) {
  fail(`allowlist reviewBy ${allowList.reviewBy} has expired (today ${today}); re-review accepted risks`);
}

const key = (id: number | string | undefined, module: string | undefined) => `${id}:${module}`;
const allowed = new Map(allowList.allow.map((e) => [key(e.id, e.module), e]));

const unexpected = blocking.filter((a) => !allowed.has(key(a.id, a.module_name)));
const seen = new Set(blocking.map((a) => key(a.id, a.module_name)));
const stale = allowList.allow.filter((e) => !seen.has(key(e.id, e.module)));

if (unexpected.length > 0) {
  console.error('check-audit: unapproved high/critical production advisories:');
  for (const a of unexpected) {
    const paths = (a.findings ?? [])
      .flatMap((f) => f.paths ?? [])
      .slice(0, 2)
      .join(', ');
    console.error(`- [${severityOf(a)}] ${a.module_name} (${a.id}) ${a.title ?? ''} @ ${a.vulnerable_versions ?? '?'} via ${paths}`);
  }
  console.error('Fix, upgrade, or add a reviewed entry to scripts/verification/audit-allowlist.json.');
  process.exit(1);
}

const counts = parsed.metadata?.vulnerabilities ?? {};
console.log(
  `check-audit: production advisories low=${counts.low ?? 0} moderate=${counts.moderate ?? 0} ` +
    `high=${counts.high ?? 0} critical=${counts.critical ?? 0}`,
);
for (const e of allowList.allow) {
  console.log(`accepted [${e.severity}] ${e.module} (${e.id}) — ${e.reason}`);
}
if (stale.length > 0) {
  console.warn(
    `warning: ${stale.length} allowlist entr${stale.length === 1 ? 'y is' : 'ies are'} no longer reported; ` +
      'remove them so the accepted-risk list stays accurate: ' +
      stale.map((e) => `${e.module}(${e.id})`).join(', '),
  );
}
console.log(`check-audit ok — ${blocking.length} high/critical, all covered (review by ${allowList.reviewBy})`);
