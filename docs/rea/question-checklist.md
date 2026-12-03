# REA question checklist

Status: **all questions unresolved**. No artifact has been supplied, so no question can be answered, partially answered, or inferred. This file records the five questions from `docs/rea/clean-room-plan.md` §2 and the evidence that would answer each one.

Rules applied throughout:

- `observed` means directly seen in a static artifact and recorded with an Evidence ID.
- `inferred` means a reasoned interpretation that is not proven by the artifact; it is never written as fact.
- `unknown` means not established, including everything about server behavior, runtime behavior, and other users' experience.
- A class name, string, manifest entry or decompiled branch is not proof of runtime behavior.

## Status summary

| ID  | Question                                                                                                 | Status     | Observed | Inferred | Unknown |
| --- | -------------------------------------------------------------------------------------------------------- | ---------- | -------- | -------- | ------- |
| Q1  | Rider/job creation, quote/booking, cancellation and receipt states                                       | Unresolved | none     | none     | all     |
| Q2  | Worker opportunity, acceptance/decline, schedule and completion interactions                             | Unresolved | none     | none     | all     |
| Q3  | Permissions, deep links, push declarations and privacy-relevant declarations                             | Unresolved | none     | none     | all     |
| Q4  | What network/payment behavior is observed, inferred, or unknown                                          | Unresolved | none     | none     | all     |
| Q5  | Which generic UX lessons apply to scheduled home services, which ride-specific behavior must be rejected | Unresolved | none     | none     | all     |

## Q1 — Rider job creation, quote/booking, cancellation and receipt states

Status: **Unresolved**. No artifact.

Evidence that would answer it: manifest components/activities reachable from the rider entry point; string and resource references to job/booking/quote/cancel/receipt concepts; state names visible in static constants or resource IDs; navigation edges between them. Each would be recorded as an Evidence ID with the exact class/method/resource and the artifact digest.

What would remain unknown even then: server-side state semantics, which states a given account sees, pricing rules, and anything decided remotely.

## Q2 — Worker opportunity, acceptance/decline, schedule and completion interactions

Status: **Unresolved**. No artifact.

Evidence that would answer it: worker entry components, notification-handling entry points, constants or strings for opportunity/accept/decline/schedule/complete, and static references between them. Package name `taxi.android.driver` alone proves nothing about these flows.

What would remain unknown: dispatch logic, eligibility, acceptance races, and server-authoritative scheduling.

## Q3 — Permissions, deep links, push declarations and privacy-relevant declarations

Status: **Unresolved**. No artifact.

Evidence that would answer it: the merged manifest's `uses-permission`, `intent-filter`, deep-link schemes/hosts, notification service declarations, and provider metadata; recorded per declaration with the artifact digest. This question is the most directly answerable statically, but only from a registered artifact.

What would remain unknown: whether a declared permission is actually requested at runtime, which data is collected, and retention.

## Q4 — Network and payment behavior: observed, inferred, unknown

Status: **Unresolved**. No artifact.

Evidence that would answer it: static endpoint hosts, TLS configuration, payment SDK references, and cleartext/network-security-config declarations. Even then, only `observed` static facts are possible; request/response contracts and payment behavior stay `unknown` unless lawfully observed in a sandbox the human authorizes.

This question must not be answered by assumption or by general knowledge of the vendor. The Wix spike (`docs/spikes/wix/`) is a separate, later assignment and does not depend on REA.

## Q5 — Generic UX lessons versus ride-specific behavior to reject

Status: **Unresolved**, and cannot be answered from static analysis alone.

Evidence that would help: Q1–Q3 findings stated generically (for example "a job shows its status history"), reviewed by product and security. Anything specific to ride-hailing — live driver tracking, surge, dispatch auctions — is out of scope per `docs/product/pilot-scope.md` and must not be imported.

Any output from this question becomes original requirements in `product-lessons.md` only after review; implementers never receive decompiled source or proprietary assets.

## Blocking conditions

The checklist stays unresolved until:

1. A lawfully acquired local artifact is registered in `docs/rea/artifact-register.md` with hash and authorization reference.
2. The Android analysis provider and its required Java/JADX tooling are confirmed available; missing tooling is a recorded blocker, not permission to install unrelated software or bypass protections.
3. The human confirms the question scope above.

## No-claims statement

This file makes no claim about FREE NOW, its application, its API, its pricing, its checkout, or its runtime behavior. Absence of a finding is not evidence of absence of a capability.
