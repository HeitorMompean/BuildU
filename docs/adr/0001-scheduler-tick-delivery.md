# ADR 0001 — Scheduler tick delivery target

- Status: Proposed
- Date: 2026-12-03
- Owner: ROOT lease (R02-M for infrastructure, R07-G for the consumer)
- Source finding: `docs/architecture/validation-report.md` B6

## Context

`file-and-infrastructure-spec.md` §5 requires `hs-<environment>-scheduler-dlq` and says "EventBridge Scheduler emits a one-minute scheduler tick". `system-architecture.md` §5 says "A scheduler places due work on SQS". `data-and-api-spec.md` §2 states `scheduled_actions.due_at` is authoritative and "EventBridge only triggers a scan".

The specifications never name the tick's destination, the IAM relationship, or the consumer. The fixed technology list excludes Lambda, and no document defines an always-running API-side scheduler. R02-M was assigned "scheduler role/tick" but cannot create a complete, least-privilege relationship without a target, and R07-G cannot implement the due-work scan against an unspecified trigger.

## Decision

Add one standard SQS queue per environment, `hs-<environment>-scheduler-tick`, to the `messaging` module, with the existing `scheduler-dlq` as its redrive target. EventBridge Scheduler's one-minute rule targets that queue with `sqs:SendMessage` only; no other action is permitted on the scheduler role.

The existing ECS worker consumes the tick queue. Its handler:

1. Selects due `scheduled_actions` rows using `FOR UPDATE SKIP LOCKED`, ordered by `due_at`, with a bounded batch and a lease/attempt update in the same transaction.
2. Enqueues the resulting domain messages to `hs-<environment>-domain-jobs`.
3. Is idempotent under duplicate or late ticks: the due-row lease, not the tick, decides what runs.

The tick queue carries a message only as a wake-up signal; it is not a business event and its body must not be treated as authoritative. The queue is standard (not FIFO); at-least-once delivery is acceptable because the scan is idempotent. CloudWatch alarms cover scheduler invocation failures and tick-queue age, alongside the existing DLQ alarms.

## Consequences

- Positive: durable trigger, no new runtime, existing worker and DLQ alarms reused, cheap at one message per minute.
- Positive: the scheduler role can be scoped to a single queue ARN, satisfying least privilege.
- Negative: up to one extra minute of latency between `due_at` and processing; acceptable because the business schedule lives in PostgreSQL.
- Negative: one more queue and alarm to provision and document in staging and production.
- Cost: negligible (one message per minute per environment).

## Alternatives considered

- **ECS `RunTask` per tick** — extra task churn, no durability if the API/worker is unavailable, and a wider scheduler role. Rejected.
- **Lambda target** — excluded from the fixed technology list by `system-architecture.md` §2 and would add a new runtime for one timer. Rejected without an ADR to add Lambda.
- **Database polling from the API** — couples scheduling to API availability and duplicates the worker's SQS concerns. Rejected.
- **EventBridge rule directly to `domain-jobs`** — would place a non-business wake-up message on the business queue with no due-row scan. Rejected.

## Resolution

Human approval of this ADR is required before R02-M adds the queue and scheduler target. R07-G implements the consumer. If the human prefers a different target, R02-M remains blocked on the `messaging` module's scheduler contract.
