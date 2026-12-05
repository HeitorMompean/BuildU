# Worker operations guide

The worker is the NestJS SQS consumer in `apps/worker`. It has no inbound
listener, no public port and no HTTP route: it polls the domain-jobs queue,
deduplicates work through the inbox and calls existing application services.

Read this with `docs/architecture/file-and-infrastructure-spec.md` (section 5)
and `docs/operations/configuration.md`. Nothing here authorizes a production
action; every command below is an example for a human operator in an approved
incident.

## Topology

| Environment | Queue | Purpose |
| --- | --- | --- |
| every | `hs-<environment>-domain-jobs` | source queue the worker long-polls |
| every | `hs-<environment>-domain-jobs-dlq` | dead-letter queue for the source queue |
| every | `hs-<environment>-scheduler-dlq` | dead-letter queue for the one-minute scheduler tick |

Queue settings (specification, not operator-tunable per incident):

- Standard queue, long polling up to 20 seconds.
- Source visibility timeout starts at 120 seconds; change only from measured
  processing time, never to "make an error go away".
- Source retention 4 days, DLQ retention 14 days.
- Redrive policy `maxReceiveCount=5`. SQS moves a message to the DLQ instead of
  delivering it a sixth time. The worker never writes to the DLQ itself.

Configuration the worker reads (values live in SSM/Secrets Manager, never in
the repository):

| Variable | Meaning | Default in code |
| --- | --- | --- |
| `AWS_REGION` | region of the queue | `us-east-1` |
| `SQS_DOMAIN_JOBS_QUEUE_URL` | source queue URL; required to start | none (startup fails) |
| `SQS_DOMAIN_JOBS_DLQ_URL` | DLQ URL, reported by startup/health logs only | empty |
| `DATABASE_URL` | runtime database role, no DDL | none (required) |
| `WORKER_CONSUMER_NAME` | inbox consumer name, lower snake case | `domain_jobs` |
| `WORKER_CONCURRENCY` | in-flight handlers per task (1–50) | `4` |
| `WORKER_POLL_WAIT_SECONDS` | long-poll duration (0–20) | `20` |
| `WORKER_VISIBILITY_TIMEOUT_SECONDS` | receive visibility and heartbeat extension | `120` |
| `WORKER_MAX_RECEIVE_COUNT` | must match the queue redrive policy | `5` |
| `WORKER_SHUTDOWN_TIMEOUT_MS` | drain window on SIGTERM | `25000` |
| `WORKER_HEALTH_LOG_INTERVAL_MS` | readiness snapshot interval, `0` disables | `60000` |
| `WORKER_AUTOSTART` | `false` boots without polling (diagnostics/tests only) | `true` |

The worker has no HTTP probe. Readiness is the `worker.health` log line
(`sqs.status`: `starting`, `ready`, `degraded`, `stopping`, `stopped`). It is
derived from consumer state, so it flips to `stopping` the moment SIGTERM
arrives, even while a 20-second long poll is outstanding. Three consecutive
poll failures report `degraded`.

## Delivery semantics

At-least-once. **Never exactly-once.** A handler can run again after a crash
between durable success and the SQS delete. Every consumer deduplicates by the
event's stable identity (`eventId`) through `inbox_messages`:

- first delivery: claim, run the handler, record `processed`, then delete;
- redelivery of processed work: `duplicate`, deleted without running the handler;
- redelivery while the first attempt is still running: `in_flight`, left
  undeleted so the owning attempt decides the outcome;
- transient failure (timeout, connection reset, throttling, unknown error):
  visibility extended with bounded backoff, then redelivered;
- permanent failure (malformed envelope, unknown event type, 4xx business
  rejection): not retried in process; SQS redrives it to the DLQ after five
  receives.

A failed SQS delete is not a business failure: the work is already durable, so
the redelivery is absorbed as a duplicate.

## Logs

Structured JSON lines, one per event. Fields: `level`, `event`, `ts`,
`consumer`, `eventId`, `eventType`, `correlationId`, `requestId`, `messageId`,
`receiveCount`, `failure`, `delaySeconds`, `inFlight`, and the consumer stats
counters.

The worker never logs:

- the message body or any payload field (addresses, phone numbers, emails,
  notes, payment data);
- access tokens, credentials or connection strings;
- the queue URL in health snapshots (only "configured: true/false");
- full stack traces for handler failures; `error` is a bounded (500 character)
  message.

Handlers must keep personally identifiable information out of thrown error
messages, because `error.message` is logged.

Useful log events:

| Event | Meaning |
| --- | --- |
| `worker.bootstrapped` | configuration summary at startup |
| `worker.health` | readiness snapshot |
| `sqs.poll_failed` | receive failed; consecutive failures drive `degraded` |
| `sqs.message_processed` | durable success, message deleted |
| `sqs.duplicate_deleted` | redelivery absorbed by the inbox |
| `sqs.delivery_in_flight` | concurrent duplicate; not deleted here |
| `sqs.message_retry_scheduled` | transient failure, visibility extended |
| `sqs.message_redrive` | permanent failure left for SQS/DLQ |
| `sqs.message_poison` | permanent failure at `maxReceiveCount`; DLQ next |
| `sqs.delete_failed` | work durable, acknowledgement lost |
| `sqs.visibility_extension_failed` | heartbeat could not extend the lease |
| `sqs.consumer_shutdown_timeout` | drain window elapsed; work abandoned |

Correlation: `eventId` identifies the message, `correlationId` ties it to the
originating request, `requestId` is present when the producer supplied one.
Grep by `correlationId`, never by payload content.

## Alarms

| Alarm | Typical cause | First response |
| --- | --- | --- |
| `ApproximateAgeOfOldestMessage` on the source queue | worker down, throttled, or too few tasks | check task count and `worker.health`; confirm `sqs.poll_failed` |
| DLQ depth > 0 and increasing | poison events, handler bug, schema drift | inspect DLQ attributes and recent `sqs.message_poison` logs; do not delete |
| Worker failure metric / task restarts | crash loop, bad configuration, database outage | read startup logs; verify `SQS_DOMAIN_JOBS_QUEUE_URL` and `DATABASE_URL` exist |
| Scheduler miss / `scheduled_actions` overdue | tick not delivered, or all workers stopped | check `scheduler-dlq` and `scheduled_actions.due_at`; due work is durable and resumes |
| `sqs.consumer_shutdown_timeout` | handler slower than the drain window | measure processing time; adjust visibility and drain window together |

A growing source-queue age with a healthy worker usually means handlers are
slow, not that messages are lost: the visibility heartbeat keeps long handlers
alive, and deletion happens only after success.

## Safe inspection

Prefer queue attributes over reading bodies. Reading a message changes its
visibility, so it removes the message from other consumers for the timeout.

```bash
# Counts and age only. No message bodies.
aws sqs get-queue-attributes \
  --queue-url "$SQS_DOMAIN_JOBS_DLQ_URL" \
  --attribute-names ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible ApproximateAgeOfOldestMessage

aws sqs get-queue-attributes \
  --queue-url "$SQS_DOMAIN_JOBS_QUEUE_URL" \
  --attribute-names ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible ApproximateAgeOfOldestMessage
```

For a specific incident, the event identity is enough to investigate without
reading the payload: search logs for `eventId` and `correlationId`, then inspect
the corresponding `outbox_events`, `inbox_messages` and `scheduled_actions`
rows (synthetic example: `eventId = evt-01HQ0000000000000000000000`).

If a body must be examined, do it on a single message in an approved change
window, with the queue paused (workers scaled to zero), and record only
non-sensitive fields:

```bash
# Example only: pauses one message for the visibility timeout. Do not delete it.
aws sqs receive-message \
  --queue-url "$SQS_DOMAIN_JOBS_DLQ_URL" \
  --max-number-of-messages 1 \
  --visibility-timeout 60 \
  --message-attribute-names All
```

Never paste a received body into a ticket, chat, spreadsheet or commit. If the
body contains personal data, treat the incident as a data-handling event.

## Redrive procedure

Order matters. Redriving a poison message without fixing the cause simply
returns it to the DLQ after five more receives.

1. Confirm the failure class from logs (`sqs.message_poison`, `failure`,
   `eventType`). A `permanent` failure needs a code or data fix; a `transient`
   failure usually clears on its own.
2. Identify the fix and ship it (worker image by immutable digest, or the
   owning service). Redrive is not a fix.
3. Confirm the source queue is healthy and the worker is `ready`.
4. Move messages with the native redrive task (it does not read or delete
   bodies and preserves message identity, so the inbox still deduplicates):

```bash
aws sqs start-message-move-task \
  --source-arn "arn:aws:sqs:<region>:<account>:hs-<environment>-domain-jobs-dlq" \
  --destination-arn "arn:aws:sqs:<region>:<account>:hs-<environment>-domain-jobs" \
  --max-number-of-messages-per-second 1
```

5. Watch `sqs.message_poison` and DLQ depth. If messages bounce back, stop the
   move task, roll back, and reopen the defect.

A move task can be cancelled with
`aws sqs cancel-message-move-task --task-handle <handle>`. Messages already
moved are not moved back automatically; they are ordinary queue messages and
the inbox deduplicates any that were already processed.

## Known limitation: no inbox claim lease (defect R08-C-01)

`inbox_messages` has no lease. A worker that dies inside a handler leaves its
row in `processing`; every later delivery is reported as `in_flight` and is
never deleted, so the message reaches the DLQ and redrive alone cannot process
it. The test `apps/worker/test/security/inbox-lease.test.ts` documents the gap
(`it.fails`). Owner: R07-G / DB lease.

Until the lease lands, recovery is a deliberate, human-approved manual step:
after confirming the crashed attempt is gone, an operator may reset only the
affected row (`status='failed'`) and then redrive the message. Never reset rows
in bulk, never delete DLQ messages, and never automate this step.

## Rollback

The worker is stateless; queue messages, `outbox_events`, `scheduled_actions`
and `inbox_messages` are the durable state.

- Roll back by deploying the previous image digest (or the previous task
  definition revision). Do not edit queue attributes to force a rollback.
- Scaling the service to zero pauses consumption safely: messages stay in the
  source queue and scheduled actions stay due in PostgreSQL.
- No database migration belongs to a worker deploy; if a migration is part of
  the change, follow that migration's own rollback plan.
- In-flight work at shutdown finishes within `WORKER_SHUTDOWN_TIMEOUT_MS`;
  anything unfinished is abandoned undeleted and redelivered after the
  visibility timeout. Duplicate processing after a rollback is expected and
  absorbed by the inbox.

## Prohibitions

- Never delete unread DLQ messages, and never purge a queue to clear an alarm.
- Never print, paste or commit message bodies, credentials, tokens, connection
  strings or personal data.
- Never point tests or local runs at a live AWS account; the suite uses
  in-memory fakes and a disposable local database only.
- Never automate payouts, refunds or payment state, and never claim Wix provides
  escrow, splits or worker transfers.
- Never describe this worker as exactly-once. It is at-least-once with
  idempotent handlers.
