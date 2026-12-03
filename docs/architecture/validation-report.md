# Architecture validation report

Assignment: R01-G — architecture validation and REA boundary.
Lease: NONE. Baseline reviewed: commit `b616de8` on `main`.
Status: review complete. No canonical document, code or infrastructure file was modified.

This report records what the specifications actually say at the reviewed baseline, what they leave unresolved, and where an upcoming round cannot be implemented without a decision. Findings cite the owning document and section. Where a claim could not be verified statically, it is marked as unverified rather than assumed.

## 1. Method

- Read in full: `system-architecture.md`, `data-and-api-spec.md`, `file-and-infrastructure-spec.md`, `pilot-scope.md`, `clean-room-plan.md`, `github-setup.md`, `tasks/rounds.md`, and all sixteen round prompt files.
- Traced every state machine in `data-and-api-spec.md` §3 mechanically (script reproduces the diagrams as directed graphs and reports terminal states and unreachable states).
- Cross-checked module names, migration IDs, route prefixes, branch names, and manifest-declared documents with a static script (§7).
- Did not apply Terraform, call AWS, run application code, open provider documentation for Wix, or inspect any APK. Those remain unverified by design (see §8).

Severity used below:

- **Blocker** — a named upcoming assignment cannot be implemented correctly or safely until this is decided or the specification is corrected.
- **Recommendation** — implementation can proceed, but the named owner should resolve the ambiguity in its round.

There is no finding that requires changing the accepted technology choices, module catalog, or repository layout.

## 2. Verification summary

| Check                                                 | Result                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| Backend module catalog vs `packages/backend` manifest | 17/17 exact match, no extras either way                                  |
| Migration allocation `0001`–`0023`                    | 23 rows, contiguous, no duplicates, no gaps                              |
| Route path prefixes (§4 + §5)                         | 55 path references / 50 unique, 0 non-`/v1` or `/health` paths           |
| Admin route prefix                                    | All admin paths use `/v1/admin`                                          |
| Branch names vs round prompts                         | 33 references, 0 duplicates, every branch named in its round file        |
| State machines                                        | 5 machines extracted; see §6 for dead ends                               |
| Declared documents present                            | 3 forward-declared documents absent (expected), plus 1 manifest omission |
| Repository identity in setup doc                      | Mismatch with the actual remote (see N9)                                 |

## 3. Blockers

### B1. Non-payment booking confirmation has no defined path

`system-architecture.md` §5 "Request to booking", step 7:

> Before payment approval, a non-payment development flow may confirm only where the specification explicitly permits it. Once payments are enabled, server-side payment confirmation is required before the booking becomes `scheduled`.

`grep -rn -i "development" docs/architecture docs/product` returns exactly this one occurrence. No document grants the permission the sentence refers to, and no feature flag, environment rule, or non-payment confirmation path is specified. `data-and-api-spec.md` §3 Booking allows `pending_payment -> scheduled`, but §5 of the same document requires server-side payment confirmation once payments exist.

Impact: payments are disabled through Round 10 (payment gate, `AGENTS.md`), while `pilot-scope.md` "Acceptance scenario" requires a booking that can start and complete. R05/R06/R07 cannot close that gap without inventing business policy. Round 10's E2E assignment inherits the same hole.

Decision needed: either define the exact permitted non-payment condition (for example a named server-side flag restricted to staging, with an audit event), or delete step 7 and require the payment gate for any `scheduled` booking. Owner: human reviewer; implementation R05/R06.

### B2. A job cannot be cancelled once a booking exists

`data-and-api-spec.md` §3 Job allows cancellation only from `draft`, `open`, `matching`, and `awaiting_quote_selection`; `booked -> closed` is the only outgoing edge from `booked`. Booking, however, allows `pending_payment -> cancelled` and `scheduled -> cancelled`.

Impact: quote acceptance moves the job to `booked` and creates a `pending_payment` booking. If that booking is then cancelled, the job has no legal transition and no terminal outcome; the aggregate is orphaned. R05/R06 cancellation handlers cannot implement the booking cancellation surface (`POST /v1/bookings/{id}/cancel`) without deciding this.

Decision needed: define `booked -> cancelled` (and the effect on the assigned worker) or explicitly forbid booking cancellation after acceptance. See ADR 0004.

### B3. An accepted quote cannot be voided when its booking is cancelled

`data-and-api-spec.md` §3 Quote: `submitted -> accepted`, and `accepted` is terminal. `superseded` is reachable only from `submitted`. `system-architecture.md` §5 requires that accepting one quote supersedes competing quotes in the same transaction, and the invariant "one accepted quote per job" is stated in R02-G's assignment.

Impact: if a `pending_payment` booking is cancelled and the job is ever reopened (or a replacement job is created for the same request), the original accepted quote remains legally accepted with no void/release transition. Re-posting without a new quote state would either duplicate the accepted quote or silently break the invariant.

Decision needed: add an `accepted -> voided` (or equivalent) transition with actor, reason, and audit semantics. Owner: R02-G domain model, R03 schema. See ADR 0004.

### B4. Database role provisioning is undefined

`file-and-infrastructure-spec.md` §4 requires distinct database roles:

> master/bootstrap: account-managed initial setup only;
> migrator: DDL and migration execution from the standalone migration task;
> runtime: only required CRUD/execute permissions, no DDL;

and states that "runtime cannot mutate ledger/audit history and cannot disable constraints". But the `database` module provisions only the RDS instance and its master secret, `scripts/db/**` contains no role bootstrap, and the R03-M prompt never assigns role creation. The first migration itself is supposed to run as the `migrator` role, which does not exist yet.

Impact: the privilege model that protects ledger/audit immutability cannot be enforced, and migrations cannot run under the specified role. R03-M and R10-M both depend on this.

Decision needed: assign role creation and credential rotation to a specific owner (R01-M infrastructure with a one-time master-credential bootstrap, or R03-M with an explicit master-credential path), and document how `migrator`/`runtime` passwords reach Secrets Manager without entering Terraform state.

### B5. Release ordering contradicts expand-before-deploy

`file-and-infrastructure-spec.md` §9 "Release order":

> 2. Deploy staging with the same digests.
> 3. Run one standalone ECS migration task using the API image and migrator role.
> 4. Deploy/stabilize services and run synthetic smoke tests.
>    ...
> 5. Promote identical image digests, run the production standalone migration, then deploy services.

Staging migrates after "deploy"; production migrates before "deploy services". The same section also says "Prefer backward-compatible expand migrations before deployment and contract cleanup later". As written, the staging sequence runs new code against the pre-migration schema, which is only safe if step 2 means "register task definitions / scale to zero" rather than "roll out services".

Impact: R10-M must implement one ordering; the document currently supports two. Decision needed: define step 2 precisely, or reorder both environments to migrate-then-roll-out. This is a specification erratum, not an architecture change.

### B6. EventBridge Scheduler has no documented target

`file-and-infrastructure-spec.md` §5 lists `hs-<environment>-scheduler-dlq` and says "EventBridge Scheduler emits a one-minute scheduler tick". `system-architecture.md` §5 says "A scheduler places due work on SQS". No queue is named for the tick itself, no target type is specified (SQS, ECS `RunTask`, or otherwise), and no IAM relationship between the scheduler role and a consumer is described. `messaging` is assigned "scheduler role/tick" without a target.

Impact: R02-M cannot finish the `messaging` module and R07-G cannot implement the scan trigger against an unspecified contract. Decision needed: see ADR 0001.

### B7. Media scanning runtime is unspecified

`file-and-infrastructure-spec.md` §6: "Objects remain quarantined until processing/scanning completes", plus byte sniffing, EXIF stripping, and rejection rules. The stack list in `system-architecture.md` §2 contains ECS/Fargate, SQS and S3 but no Lambda or third-party scanning service, and the `media` module manifest names only backend files (`media-processor.ts`). Nothing states where processing runs, what enforces timeouts, or how poison media messages reach the DLQ.

Impact: R06-M cannot implement quarantine release without choosing a compute path that the architecture does not currently include. Decision needed: see ADR 0003.

### B8. Admin BFF session, CSRF and step-up strategy is unspecified

The admin manifest includes `api/auth/[...cognito]/route.ts` and states "BFF routes never expose admin tokens to browser JavaScript". `system-architecture.md` §8 requires TOTP MFA for administrators and local permission checks; `data-and-api-spec.md` §6 requires "step-up/recent administrative authentication before high-risk actions when supported by the chosen Cognito flow". No document defines session storage, cookie attributes, CSRF protection, logout/revocation, or which permissions require step-up.

Impact: R04-C (admin shell) and R05-C (request admin) would each have to invent an authentication design, with a real risk of storing tokens in browser-readable storage. Decision needed: see ADR 0002.

### B9. Refund states cannot express a partial refund followed by a full refund

`data-and-api-spec.md` §3 Payment:

> paid -> refund_pending -> partially_refunded | refunded

`partially_refunded` has no outgoing edge, although `pilot-scope.md` includes refunds and admin refund endpoints are repeatable. A second refund after a partial refund has no legal state.

Impact: R11 (payment core, gated on `WIX_OK`) and R14 (payment contracts) cannot model cumulative refunds; ledger posting does not state whether a full refund after a partial one is one transaction or several. Decision needed: see ADR 0005. This is recorded now because it changes a canonical state list, not because payment work may start early.

## 4. Non-blocking recommendations

**N1. Precise-location visibility state is undefined.** `system-architecture.md` §5 step 8 says the assigned worker sees the precise service location "after the booking reaches the appropriate state"; `pilot-scope.md` only requires that only the assigned worker receives it. Recommend naming the state (`scheduled`, not `pending_payment`) and a coarse fallback before `scheduled`. R07-M depends on it; the R01-C privacy data map should record the retention rule.

**N2. Worker verification has no reinstatement path.** `data-and-api-spec.md` §3 Worker verification ends at `suspended` with no outgoing edge, while administrators need to suspend and later restore workers. Recommend deciding whether `suspended -> pending | verified` exists and which permission controls it. R03/R05.

**N3. Mobile minimum-supported-version policy is absent.** `file-and-infrastructure-spec.md` §10 fixes `runtimeVersion` fingerprinting but no document defines a minimum supported app version, a forced-upgrade response, or how the API rejects retired clients. Backward compatibility is required by `data-and-api-spec.md` §7, but nothing enforces it. Recommend defining this before R04-M/R10-M.

**N4. Public link routes share the admin host.** The admin manifest exposes `open/[...path]/route.ts`, `payments/wix/return/route.ts` and `.well-known/**` on the same Next.js service as authenticated admin pages and the BFF. Nothing states that these routes must be unauthenticated-but-token-scoped, `no-store`, and isolated from admin cookies. Recommend an explicit public-route allowlist and a test that admin session cookies are never reflected to those handlers. R04-C/R06-C.

**N5. Payment confirmation can race booking cancellation.** A provider event may reconcile a payment as `paid` after the booking was cancelled from `pending_payment`. No document states whether the result is an automatic refund, manual finance review, or a rejected event. Recommend deciding with the human refund policy before R11; the refund state gap is B9.

**N6. Device-token protection is under-specified.** `data-and-api-spec.md` §2 migration `0011` says tokens are "encrypted/protected" but no key purpose or envelope format is defined. The `kms` module is generic. Recommend envelope encryption with the environment key and a documented rotation path. R03/R09.

**N7. Append-only enforcement is not testable yet.** The requirement that runtime cannot mutate ledger/audit history depends entirely on database grants (B4). Once roles exist, R03 and R06-C should add a test that the runtime role cannot `UPDATE`/`DELETE` those tables and cannot disable constraints.

**N8. Contract workflow sequencing.** `data-and-api-spec.md` §7 requires CI to verify a clean regeneration diff, while `contracts.yml` is not in any Round 1 or Round 2 allowlist and first appears with R04-G. R01-M's `check-generated.ts` covers this inside `ci.yml`; no action needed, but branch protection should not require a `contracts` check before that workflow exists.

**N9. Repository name in setup documentation is wrong.** `operations/github-setup.md` §1 instructs creating a private repository named `home-services-marketplace`; the actual remote observed in this workspace is `https://github.com/HeitorMompean/BuildU.git`. The name feeds OIDC trust configuration and onboarding, so the document should be corrected by its owner. This report does not edit it.

**N10. Document manifest drift.** `file-and-infrastructure-spec.md` §2 declares `docs/security/threat-model.md` but not the `docs/privacy/**` files or `docs/security/security-acceptance-tests.md` that R01-C is assigned to create, and it does not list `docs/architecture/validation-report.md` added by R01-G. `docs/operations/deployment.md` and `docs/operations/payments.md` are forward-declared and absent as expected. Recommend reconciling the manifest in a later documentation assignment; no code depends on it.

**N11. Duplicate route mentions are method variants, not duplicates.** Five paths appear twice in §4/§5 because different verbs are listed separately (`/v1/me`, `/v1/jobs`, `/v1/jobs/{id}`, `/v1/notification-devices/{id}`, `/v1/admin/payouts`). No action; recorded so later checks do not flag them.

## 5. Deliberately deferred (not re-litigated here)

- **Booking disputed state.** `data-and-api-spec.md` §3 explicitly defers the choice between a booking status and a separate dispute association to the Round 2 domain model. This report does not pre-empt it; it does note that `disputed` is terminal in the diagram, so the winning interpretation must define how a booking leaves dispute resolution.
- **Wix capabilities.** Not asserted or evaluated here; R02-C owns the spike and only a human may record `WIX_OK`.
- **REA findings.** No artifact exists; see the three files under `docs/rea/` added by this assignment. No claim about FREE NOW is made.
- **Legal, retention, refund and worker-verification policy.** `pilot-scope.md` assigns these to humans.

## 6. State-machine extraction

Parsed mechanically from `data-and-api-spec.md` §3, expanding chained edges and slash/pipe groups.

| Machine | States | Edges | Terminal states                                              | Unreachable states |
| ------- | ------ | ----- | ------------------------------------------------------------ | ------------------ |
| Job     | 8      | 12    | `closed`, `cancelled`, `expired`                             | none               |
| Quote   | 7      | 6     | `accepted`, `rejected`, `withdrawn`, `expired`, `superseded` | none               |
| Booking | 6      | 8     | `cancelled`, `disputed`                                      | none               |
| Payment | 8      | 9     | `cancelled`, `failed`, `partially_refunded`, `refunded`      | none               |
| Payout  | 4      | 4     | `settled`, `rejected`                                        | none               |

Observations from the extraction:

1. Job `booked` has exactly one outgoing edge (`closed`); there is no cancellation or expiry path. Combined with booking cancellation this produces B2.
2. Quote `accepted` is terminal; no edge releases it. Combined with booking cancellation this produces B3.
3. Payment `partially_refunded` is terminal; no edge reaches `refunded` from it (B9).
4. Booking `disputed` is terminal, while the dispute machine (`open -> under_review -> resolved -> closed`) resolves independently. The Round 2 interpretation must define the booking's post-resolution state.
5. The literal state label in the source is `disputed (only under an approved dispute policy)`; the parenthetical is policy text, not part of the identifier. R02-G should name the state `disputed` and encode the policy as a guard.

No machine has an unreachable state, and no machine declares an initial state explicitly; each machine's start state is implied by the diagram (Job `draft`, Quote `draft`, Booking `pending_payment`, Payment `created`, Payout `pending`). R02-G should make initial states explicit in code.

## 7. Documentation consistency checks (commands and results)

All commands ran from the repository root of the R01-G worktree at `b616de8` on 2026-12-03.

1. **Module catalog vs manifest** — extracted the 17 module names from the `system-architecture.md` §4 table and the 17 module directories from the `packages/backend` block of `file-and-infrastructure-spec.md` §2. Result: `onlyCatalog: []`, `onlyManifest: []`.
2. **Migration IDs** — matched every ``| `NNNN` | `name` |`` row in `data-and-api-spec.md` §2. Result: 23 rows, `0001`–`0023` contiguous, `dupIds: []`, `missingIds: []`, `extraIds: []`.
3. **Route prefixes** — extracted path tokens from §4 and the payment table in §5. Result: 55 references, 50 unique, `badPrefix: []`; five repeats are method variants (N11) and all admin paths are under `/v1/admin`.
4. **Branch names** — 33 backticked branch names in `tasks/rounds.md`, checked for duplicates and matched against the round file implied by the row's round number. Result: 0 duplicates, 0 mismatches.
5. **State machines** — see §6; the script reports terminal and unreachable states from the literal diagrams.
6. **Manifest document presence** — declared `docs/**.md` entries checked with `fs.existsSync`. Missing: `docs/security/threat-model.md` (R01-C deliverable), `docs/operations/deployment.md`, `docs/operations/payments.md` (later rounds). `docs/privacy/**` is created by R01-C but not declared (N10). The first version of this check also produced a false positive for `.github/pull_request_template.md` because the regular expression ignored the manifest's `.github/` block; corrected before recording.
7. **Phrase search** — on the baseline specification files (`system-architecture.md`, `data-and-api-spec.md`, `file-and-infrastructure-spec.md`, `pilot-scope.md`), `grep -rn -i "development"` returns one hit (B1); `grep -rn -i "session\|cookie"` returns one hit, the §4 prohibition on a module named `sessions`, and nothing about an admin session or cookie design (B8); `grep -rn -i "minimum version\|unsupported version\|force-upgrade"` returns no hit (N3). The counts exclude this report, which necessarily contains those words.
8. **Repository identity** — `git remote -v` reports `https://github.com/HeitorMompean/BuildU.git`; `operations/github-setup.md` §1 names `home-services-marketplace` (N9).

What these checks do not prove: they are text-consistency checks. They do not prove the specifications are complete, that routes are authorized correctly, or that any implementation matches them.

## 8. Not validated

- No Terraform plan or apply, no AWS account access, and no confirmation of RDS PostgreSQL 16/PostGIS or instance-class availability in the target region.
- No application build or runtime; the state machines were analyzed statically, not executed.
- No Wix documentation review; no claim about checkout, webhooks, refunds, or regional availability.
- No APK, hash, manifest, or runtime evidence; the REA position remains `unresolved`.
- No mobile store or EAS policy review; `pilot-scope.md` human policies remain open.
- No load, concurrency, or penetration testing.

## 9. Decisions required from a human

1. B1 — authorize or remove a non-payment booking confirmation path.
2. B2/B3 — approve the job and quote transitions in ADR 0004 (canonical state change).
3. B4 — assign database role provisioning and credential delivery.
4. B5 — correct the release ordering text.
5. B6/B7/B8/B9 — confirm ADRs 0001, 0002, 0003 and 0005 (or direct alternatives).
6. N1, N3, and the `pilot-scope.md` policy list — location visibility, mobile upgrade policy, retention, refunds.

Nothing in this report authorizes implementation; each decision belongs to its owning round and the human reviewer.
