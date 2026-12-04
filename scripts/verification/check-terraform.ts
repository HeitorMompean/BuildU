// R02-M static guardrails over infra/terraform source. Complements
// `terraform test` (which cannot see mock-unknown attributes) and the CI
// IaC scanner. Fails on violations; reports placeholder inventory.
// Run: pnpm check-terraform
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..', 'infra', 'terraform');
const failures: string[] = [];
const notes: string[] = [];

function tfFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    if (e === '.terraform' || e === 'tests') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...tfFiles(p));
    else if (e.endsWith('.tf')) out.push(p);
  }
  return out;
}

function modules(): string[] {
  return readdirSync(join(ROOT, 'modules')).filter((e) =>
    statSync(join(ROOT, 'modules', e)).isDirectory(),
  );
}

const rel = (p: string) => p.slice(ROOT.length + 1);

// 1. No open ingress except the ALB 80/443 rules (by design, redirect to TLS).
for (const f of tfFiles(join(ROOT, 'modules', 'network'))) {
  const src = readFileSync(f, 'utf8');
  const blocks = src.split('resource "aws_vpc_security_group_ingress_rule"');
  for (const b of blocks.slice(1)) {
    const name = (b.match(/^\s*"([^"]+)"/) ?? [])[1] ?? '?';
    const open = /cidr_ipv4\s*=\s*"0\.0\.0\.0\/0"/.test(b);
    if (open && !/^alb_(https?)$/.test(name))
      failures.push(`${rel(f)}: ingress rule "${name}" open to 0.0.0.0/0 (only alb_http/alb_https may be)`);
  }
}

// 2. Compute/data planes stay private: literals must be present and false.
const netSrc = readFileSync(join(ROOT, 'modules', 'network', 'main.tf'), 'utf8');
for (const tier of ['app', 'data']) {
  if (!new RegExp(`resource "aws_subnet" "${tier}"[\\s\\S]*?map_public_ip_on_launch\\s*=\\s*false`).test(netSrc))
    failures.push(`network: ${tier} subnets must set map_public_ip_on_launch = false`);
}
for (const m of modules()) {
  for (const f of tfFiles(join(ROOT, 'modules', m))) {
    const src = readFileSync(f, 'utf8');
    if (/assign_public_ip\s*=\s*true/.test(src)) failures.push(`${rel(f)}: assign_public_ip = true is forbidden`);
    if (/publicly_accessible\s*=\s*true/.test(src)) failures.push(`${rel(f)}: publicly_accessible = true is forbidden`);
  }
}

// 3. Every S3 bucket has a full public-access block (resource blocks here
// contain only flat assignments, so [^}]* safely captures the full body).
function configDirs(): { label: string; dir: string }[] {
  const out = modules().map((m) => ({ label: m, dir: join(ROOT, 'modules', m) }));
  for (const env of ['staging', 'production']) out.push({ label: `bootstrap/${env}`, dir: join(ROOT, 'bootstrap', env) });
  return out;
}
for (const { label, dir } of configDirs()) {
  const src = tfFiles(dir).map((f) => readFileSync(f, 'utf8')).join('\n');
  const buckets = [...src.matchAll(/resource "aws_s3_bucket" "(\w+)"/g)].map((x) => x[1]);
  const pabs = [...src.matchAll(/resource "aws_s3_bucket_public_access_block" "(\w+)" \{([^}]*)\}/g)];
  for (const b of buckets) {
    const hit = pabs.find((p) => new RegExp(`bucket\\s*=\\s*aws_s3_bucket\\.${b}\\.id`).test(p[2]));
    if (!hit) {
      failures.push(`${label}: S3 bucket "${b}" has no aws_s3_bucket_public_access_block`);
      continue;
    }
    for (const flag of ['block_public_acls', 'block_public_policy', 'ignore_public_acls', 'restrict_public_buckets']) {
      if (!new RegExp(`${flag}\\s*=\\s*true`).test(hit[2]))
        failures.push(`${label}: bucket "${b}" must set ${flag} = true`);
    }
  }
}

// 4. Queue redrive references the DLQ resource with maxReceiveCount=5.
const msgSrc = readFileSync(join(ROOT, 'modules', 'messaging', 'main.tf'), 'utf8');
if (!/deadLetterTargetArn\s*=\s*aws_sqs_queue\.domain_dlq\.arn/.test(msgSrc))
  failures.push('messaging: domain-jobs must reference aws_sqs_queue.domain_dlq.arn (not a hardcoded ARN)');
if (!/maxReceiveCount\s*=\s*5/.test(msgSrc))
  failures.push('messaging: domain-jobs must use maxReceiveCount = 5');

// 5. Deletion protection is environment-wired, never hardcoded.
const dbSrc = readFileSync(join(ROOT, 'modules', 'database', 'main.tf'), 'utf8');
if (!/deletion_protection\s*=\s*var\.deletion_protection/.test(dbSrc))
  failures.push('database: deletion_protection must follow var.deletion_protection');
if (!/multi_az\s*=\s*var\.multi_az/.test(dbSrc))
  failures.push('database: multi_az must follow var.multi_az');

// 6. Required tags everywhere: module locals or env provider default_tags.
for (const m of modules()) {
  const src = tfFiles(join(ROOT, 'modules', m)).map((f) => readFileSync(f, 'utf8')).join('\n');
  if (!/Project\s*=\s*var\.project/.test(src) || !/Environment\s*=\s*var\.environment/.test(src))
    failures.push(`${m}: missing Project/Environment tags wired to variables`);
}
for (const env of ['staging', 'production']) {
  const src = readFileSync(join(ROOT, 'envs', env, 'providers.tf'), 'utf8');
  if (!/default_tags/.test(src)) failures.push(`envs/${env}: provider default_tags required`);
}

// 7. Environment separation between staging and production roots.
const st = readFileSync(join(ROOT, 'envs', 'staging', 'main.tf'), 'utf8');
const pr = readFileSync(join(ROOT, 'envs', 'production', 'main.tf'), 'utf8');
const cidrs = (s: string) => [...s.matchAll(/\d+\.\d+\.\d+\.\d+\/\d+/g)].map((x) => x[0]).sort().join(',');
if (cidrs(st) === cidrs(pr)) failures.push('envs: staging and production must use distinct CIDRs');
if (/multi_az\s*=\s*true/.test(st)) failures.push('envs/staging: must stay Single-AZ');
if (!/multi_az\s*=\s*true/.test(pr)) failures.push('envs/production: must be Multi-AZ');
if (!/deletion_protection\s*=\s*true/.test(pr)) failures.push('envs/production: must enable deletion protection');
if (!/nat_count\s*=\s*1\b/.test(st)) failures.push('envs/staging: must use 1 NAT gateway (cost-conscious)');
if (!/nat_count\s*=\s*2\b/.test(pr)) failures.push('envs/production: must use 2 NAT gateways (one per AZ)');

// 8. Placeholder validation: sentinel defaults must be documented in
// terraform.tfvars.example (humans supply real values; never commit them).
const SENTINELS = [/000000000000/, /example\.com/, /00000000-0000-0000-0000-000000000000/];
for (const env of ['staging', 'production']) {
  const varsSrc = readFileSync(join(ROOT, 'envs', env, 'variables.tf'), 'utf8');
  const example = readFileSync(join(ROOT, 'envs', env, 'terraform.tfvars.example'), 'utf8');
  const varBlocks = [...varsSrc.matchAll(/variable "(\w+)" \{([\s\S]*?)\n\}/g)];
  for (const [, name, body] of varBlocks) {
    const def = (body.match(/default\s*=\s*(.*)/) ?? [])[1] ?? '';
    if (SENTINELS.some((re) => re.test(def)) || (/default\s*=\s*""/.test(body) && !/description/.test(body))) {
      if (!new RegExp(`#?\\s*${name}\\s*=`).test(example))
        failures.push(`envs/${env}: placeholder default for "${name}" is not documented in terraform.tfvars.example`);
      else notes.push(`envs/${env}: "${name}" still needs a human-supplied value`);
    }
  }
}

if (notes.length) console.log('placeholders needing human input:\n- ' + notes.join('\n- '));
if (failures.length) {
  console.error('terraform static-check failures:\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('terraform static checks ok');
