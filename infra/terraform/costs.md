# Infrastructure cost estimate (R02-M)

Estimate only. Nothing is provisioned, no invoice exists, and prices change.
Figures are USD per month for one environment running 24/7 in `us-east-1`,
using on-demand pricing and the starting sizes in
`docs/architecture/file-and-infrastructure-spec.md` §4. They exclude tax,
support plans, and committed-use discounts.

## Assumed inputs

| Input | Staging | Production |
| --- | --- | --- |
| API tasks | 1 × 0.5 vCPU / 1 GiB | 2 × 0.5 vCPU / 1 GiB |
| Admin tasks | 1 × 0.5 vCPU / 1 GiB | 2 × 0.5 vCPU / 1 GiB |
| Worker tasks | 1 × 1 vCPU / 2 GiB | 1 × 1 vCPU / 2 GiB |
| NAT gateways | 1 | 2 |
| RDS instance class | `db.t4g.micro`, Single-AZ | `db.t4g.small`, Multi-AZ |
| RDS storage | 20 GiB gp3 (autoscale to 100) | 20 GiB gp3 (autoscale to 100) |
| Logs | ~5 GiB/month | ~10 GiB/month |
| Media | < 10 GiB | < 10 GiB |
| Email | SES, low volume | SES, low volume |

Instance classes, NAT count, and task counts are placeholders chosen for a
pilot. The real values come from `terraform.tfvars` and must be re-priced
before any apply.

## Monthly estimate

| Service | Staging | Production | Notes |
| --- | --- | --- | --- |
| ECS Fargate (API/admin/worker) | $72 | $108 | 0.04048/vCPU-h + 0.004445/GB-h |
| NAT gateway | $33 | $66 | $0.045/h each; data processing extra |
| Application Load Balancer | $22 | $22 | ~$16 fixed + LCU usage |
| RDS PostgreSQL | $14 | $51 | t4g.micro single-AZ / t4g.small multi-AZ + 20 GiB |
| S3 (media, state, logs) | $2 | $2 | versioned media bucket, lifecycle rules |
| SQS + EventBridge Scheduler | $1 | $1 | standard queues, low volume |
| CloudWatch (logs, alarms, dashboards) | $5 | $7 | ingest + retention |
| KMS | $4 | $4 | environment keys, rotation |
| Secrets Manager | $3 | $3 | DB/provider secrets |
| ECR | $1 | $1 | image repositories with lifecycle |
| Route 53 | $1 | $1 | one hosted zone per environment/domain |
| ACM | $0 | $0 | public certificates are free |
| Cognito | $0 | $0 | below the 50k MAU free tier |
| SES | $0 | $0 | sandbox/low volume |
| Data transfer out | $5 | $8 | modest pilot traffic |
| **Approx. total** | **~$160** | **~$275** | ±20% depending on traffic and logs |

Budget guardrail: set the monthly budget from the required human input and
alarm at 50/80/100%. Do not treat this table as that budget.

## Largest levers

- **NAT gateways** are fixed cost. Production's two-NAT requirement adds
  ~$33/month; staging already uses the minimum of one.
- **Fargate task count and size** scale linearly. Production runs duplicate
  API/admin tasks for availability; worker scale-to-zero outside pilot hours
  would save ~$36/month if scheduling tolerates it.
- **RDS class** dominates. `db.t4g.micro` staging is cheap; production
  Multi-AZ doubles the instance cost by design.
- **Logs** grow quietly. Set retention explicitly and avoid debug-level
  logging in production.

## Not included

- Wix, Expo/EAS, maps/geocoding, Sentry, or any provider subscription.
- Domain registration, Apple/Google developer accounts, store fees.
- Backup restore drills, cross-region copies, WAF/Shield Advanced, or
  increased RDS retention (these depend on human policy decisions).
- Data transfer from real traffic; the estimate assumes pilot volume.
- An applied Terraform run: `terraform plan` on a real account is the only
  way to confirm these numbers, and it has not been run.
