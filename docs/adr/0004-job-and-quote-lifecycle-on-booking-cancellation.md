# ADR 0004 — Job and quote lifecycle when a booking is cancelled

- Status: Proposed (requires human approval; changes canonical state lists)
- Date: 2026-12-03
- Owner: CONTRACTS lease, R02-G (domain), schema in R03-M, handlers in R05/R06
- Source finding: `docs/architecture/validation-report.md` B2 and B3

## Context

`data-and-api-spec.md` §3 Job allows cancellation only from `draft`, `open`, `matching` and `awaiting_quote_selection`; `booked -> closed` is the only edge out of `booked`. Booking allows `pending_payment -> cancelled` and `scheduled -> cancelled`. Quote allows `submitted -> accepted`, after which `accepted` is terminal with no transition releasing it.

Quote acceptance moves the job to `booked`, creates a `pending_payment` booking and supersedes competing quotes. If that booking is cancelled, the job has no legal next state and the accepted quote remains accepted forever. The public surface includes `POST /v1/bookings/{id}/cancel`, so this is reachable in the pilot, not a theoretical edge.

The specifications do not say whether a cancelled booking should cancel the job, reopen it, or leave it `booked`; they also do not define a release transition for the accepted quote.

## Decision

Treat booking cancellation as authoritative for its job and quote, in one transaction:

1. Job: add `booked -> cancelled`. Cancelling a booking from `pending_payment` or `scheduled` cancels the job, records `status_history`, and emits audit and outbox events. A cancelled job is terminal; re-posting the same work creates a new job with a new ID.
2. Quote: add `accepted -> voided`, reachable only through the cancellation command and only for the quote that produced the cancelled booking. `voided` is terminal and immutable. Competing quotes that were already `superseded` are unchanged.
3. Worker availability: cancellation releases any capacity or schedule hold taken at acceptance, as part of the same application-service transaction.
4. Guards: only the booking's customer, the assigned worker where policy permits, or an administrator with the relevant permission may cancel; the domain command takes actor, current state, version and reason, and rejects stale versions.
5. No other transition changes: `booked -> closed` still applies only through completion, and `pending_payment -> scheduled` still requires payment confirmation.

This ADR does not choose who may cancel or the refund consequence; both remain human policy (`pilot-scope.md` "Human policies required before launch"). It defines only the state consequences once cancellation is authorized.

## Consequences

- Positive: removes two orphan states and makes the "one accepted quote per job" invariant hold through cancellation.
- Positive: re-posting is explicit and auditable instead of silently reusing a booked job.
- Negative: adds two states (`job.cancelled` already exists; `quote.voided` is new) to canonical lists and to database constraints. Existing migrations do not need changes because no payment/quote migration has merged yet.
- Negative: clients must handle `voided` and a cancelled job; the mobile contract is additive before launch.
- Follow-up: R02-G implements transitions and tests, R03-M adds the constraint/state column value, R05/R06 wire the cancellation command, R04-G reflects it in DTOs.

## Alternatives considered

- **Return the job to `open` on booking cancellation** — supports re-quoting without a new job, but complicates "one accepted quote per job", matching snapshots and opportunity limits. Deferred; requires a separate ADR if the product wants it.
- **Leave the job `booked` and only cancel the booking** — current implicit behaviour; produces an aggregate that can never reach a terminal state. Rejected.
- **Allow `accepted -> superseded`** — reuses a state that means "another quote won", which is false and would corrupt reporting. Rejected in favour of a distinct `voided`.
- **Soft-delete the booking and keep everything else** — hides the inconsistency from history and audit. Rejected.

## Resolution

R02-G must not implement this until a human approves the two added transitions. If approved, the canonical `data-and-api-spec.md` §3 diagrams are updated by their owner; this ADR records the decision and the implementation rounds do not edit the specification themselves.
