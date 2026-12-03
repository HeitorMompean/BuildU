# ADR 0005 — Payment refund lifecycle for partial and full refunds

- Status: Proposed
- Date: 2026-12-03
- Owner: CONTRACTS + DB leases, R11-G (payment core), contracts in R14-G
- Source finding: `docs/architecture/validation-report.md` B9

## Context

`data-and-api-spec.md` §3 Payment defines:

```text
paid -> refund_pending -> partially_refunded | refunded
```

`partially_refunded` has no outgoing edge. `pilot-scope.md` includes refunds in scope, `data-and-api-spec.md` §5 exposes `POST /v1/admin/payments/{id}/refunds`, and finance permissions include `payments:refund`. A customer can therefore receive a partial refund and later a full refund of the remaining amount, but the state machine cannot represent the second step.

The document also does not say whether refunds are cumulative ledger transactions or one adjusted transaction, nor how the paid amount is protected against over-refund.

## Decision

Model refunds as a cumulative sequence with an explicit ceiling:

1. Add `partially_refunded -> refund_pending` (a further refund is initiated) and `partially_refunded -> refunded` (the remaining balance is refunded). `refunded` stays terminal.
2. Every refund request moves the payment to `refund_pending` with a refund attempt record holding amount, currency, reason, actor, provider reference and idempotency key. Provider confirmation, not the request, moves it to `partially_refunded` or `refunded`.
3. Invariant: `sum(confirmed refunds) <= paid amount`, one currency, checked in the domain and enforced with a database constraint/trigger where practical. An over-refund attempt is rejected, not clamped.
4. Each confirmed refund writes its own balanced ledger transaction (debit customer/refund clearing, credit revenue/adjustment accounts as defined in R11); ledger history is never edited. The payment aggregate stores the cumulative refunded minor units for fast checks, but the ledger remains the financial source of truth.
5. Only trusted server-side reconciliation sets a refund state; a browser return or an admin click alone never does.
6. Refund eligibility (time window, cancellation cause, fees) remains human policy and is a guard input, not part of this state change.

## Consequences

- Positive: partial-then-full refunds are representable and auditable, and over-refund is blocked at two layers.
- Positive: aligns with append-only ledger rules and idempotent provider events.
- Negative: one more state and an extra transition to test for concurrency (two refunds racing on the same remaining balance).
- Negative: downstream reporting must treat `partially_refunded` as non-terminal.
- Follow-up: R11-G implements and tests concurrent refunds, duplicate events, currency mismatch and over-refund; R14-G exposes the contract.

## Alternatives considered

- **Single refund only** — fails normal partial-refund-then-rest policy and would force refunds outside the system. Rejected.
- **Derive state from ledger balance with no payment refund states** — cleaner financially but removes an explicit operational state the admin UI needs, and still needs a concurrency guard. Deferred; can supersede this ADR after R11 if the ledger is authoritative enough.
- **Allow `refunded -> refund_pending`** — permits refunding more than was paid unless the ceiling is enforced; the explicit `partially_refunded` path makes the remaining balance visible. Rejected.

## Resolution

Payment work cannot start before a human records `WIX_OK`, so this ADR is a design prerequisite for R11, not authorization to implement. R11-G must return for approval if provider evidence contradicts the cumulative model.
