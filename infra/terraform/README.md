# Terraform baseline and CI (R01-M, R02-M)

Environment-separated staging/production roots compose reusable modules.
Bootstrap roots create remote state (S3 + DynamoDB lock) and GitHub OIDC roles
only.

- No `terraform apply` has been run; no real resources exist.
- All unknown account/domain/mobile/provider values are variables (see
  `envs/*/variables.tf` and `envs/*/terraform.tfvars.example`).
- State is encrypted; production requires manual approval in CI.
- See `costs.md` for an explicit monthly estimate and its assumptions.

## Layout

```text
infra/terraform/
  versions.tf              Terraform/provider pins (>= 1.9, aws ~> 5.0)
  modules/                 kms, network, edge, ecr, database, messaging,
                           media, auth, ses, config, compute,
                           release_artifacts, observability
  envs/{staging,production}       environment roots
  bootstrap/{staging,production}  state + OIDC roles only
```

Each module has `tests/*.tftest.hcl` with plan-only `mock_provider` tests
(no AWS credentials). The environment roots are validated but not tested.

## Local checks

```bash
pnpm check-terraform                     # static guardrails + placeholder inventory
pnpm check-audit                         # production dependency gate
bash scripts/verification/run-terraform-tests.sh   # fmt + init + validate + test
```

`run-terraform-tests.sh` runs `terraform fmt -check`, `init -backend=false`,
`validate`, and `terraform test` for every module, both environment roots, and
both bootstrap roots. It needs only the Terraform CLI; provider downloads are
cached when `TF_PLUGIN_CACHE_DIR` is set.

Manual per-root equivalent:

```bash
cd infra/terraform/envs/staging
terraform init -backend=false -input=false
terraform validate
terraform test        # modules only
```

## Workflows

| Workflow | Trigger | What it does | AWS access |
| --- | --- | --- | --- |
| `ci.yml` | PR, push to `main` | frozen install, lint, typecheck, test, build, generated/boundary/secret/terraform static checks, plus the Terraform job | none |
| `security.yml` | PR, push to `main`, weekly | production dependency audit (allowlisted), gitleaks 8.27.2, tfsec 1.28.14 | none |
| `infrastructure.yml` | PR touching `infra/terraform/**`, manual | fmt/validate/native tests, then a staging `plan` in the read-only OIDC role | OIDC, read-only |

**No workflow ever runs `terraform apply`.** Production applies require a
separate, human-approved change and are not implemented in this round.

### Dependency gate

`pnpm check-audit` fails on any **new** high/critical production advisory.
Accepted risks live in `scripts/verification/audit-allowlist.json` with a
reason each and a `reviewBy` date; an expired date fails the gate. Build-only
Expo/Metro tooling that cannot affect shipped code is recorded there rather
than silently ignored. The critical `cross-spawn`, `postcss`, and `sharp`
findings were removed with pnpm overrides in the root `package.json`.

### Plan role and trust

`bootstrap/<env>/ci_plan_role.tf` creates `<project>-<env>-github-plan`:

- trusted only for `repo:<org>/<repo>:pull_request` through GitHub OIDC;
- `ReadOnlyAccess` plus read on the state bucket and the lock table;
- no long-lived AWS keys anywhere.

The deploy role (`deploy_role_arn` output) is separate and is not used by any
pull-request workflow.

## Required GitHub configuration (values never committed)

Repository **variables** (Settings → Secrets and variables → Actions → Variables):

| Variable | Source |
| --- | --- |
| `AWS_PLAN_ROLE_ARN` | `terraform output plan_role_arn` in `bootstrap/staging` |
| `AWS_REGION` | approved region, e.g. `us-east-1` |
| `TF_STATE_BUCKET` | `terraform output state_bucket` in `bootstrap/staging` |
| `TF_LOCK_TABLE` | `terraform output lock_table` in `bootstrap/staging` |

No repository secrets are required for these workflows. `AWS_PLAN_ROLE_ARN` is
a role ARN, not a credential.

Until `AWS_PLAN_ROLE_ARN` is set, the `plan` job is skipped while validate and
tests still run. Create the protected `staging-plan` environment (no required
reviewers needed for a read-only plan; restrict who may run it) and
`production` (manual approval) in GitHub before enabling applies in a later
round.

Bootstrap apply is a one-time human action performed with an administrator
session; it creates state and roles only. This repository does not automate it.

## Unresolved inputs

Missing and required before any real plan/apply:

- AWS account IDs, region, and monthly budget for both environments.
- Root domain, hosted zone ID, and ACM certificate ARN per environment.
- Alert email addresses and SES sender identities.
- RDS instance classes, backup retention, and final-snapshot policy.
- Apple/Android identifiers, Expo project ID, maps provider, Wix account
  evidence, and the legal/retention policies from `docs/product/pilot-scope.md`.

All are variables with validation; none is invented in code.
