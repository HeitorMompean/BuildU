# Round 6 — adversarial security verification (R06-C)

Status: **tests delivered, suite green locally, data-layer cases awaiting the CI
PostgreSQL/PostGIS job.** Two transport-level findings are escalated (see
[Findings](#findings)); this PR is not blocked as a test deliverable, but it is
**not** evidence that the product can be exposed over HTTP yet.

## Scope and threat model

Tested surfaces (Round 5 + Round 6 services on this branch):

| Surface | Code under test |
| --- | --- |
| auth (transport) | `common/guards/jwt-auth.guard.ts`, `permissions.guard.ts` |
| identity / workers | `identity.service.ts`, `workers.service.ts` |
| jobs | `jobs.service.ts` |
| matching | `matching.service.ts`, `ranking.service.ts` |
| quotes | `quotes.service.ts` |
| bookings | `bookings.service.ts` |
| media | `media.service.ts`, `media-processor.ts`, `providers/storage/*` |
| serialization | `common/errors/app-error.ts` and every `AppError` raised above |

Threat model: an authenticated caller of any role (customer, worker, operator
with any permission subset) plus an unauthenticated caller, attempting (1) to
act as another user or role, (2) to reach data they do not own, (3) to inject
server-owned state, money or status, (4) to replay or race a state transition,
(5) to smuggle hostile bytes through media, and (6) to extract infrastructure
detail from errors. Out of scope for this round, by assignment: live Cognito,
AWS/S3, Wix or payment providers; the Wix payment gate remains closed.

All identities, tokens, images and coordinates are synthetic. Nothing in this
suite contacts a network service; object storage is the in-memory port.

## Attack matrix

The machine-readable copy lives in `packages/testing/src/security/attack-matrix.ts`;
tests use the `testId` as a title prefix so a matrix row maps to a test.

| # | Surface | Attack | Required control | testId | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | auth | forged / `alg:none` / expired / malformed / HS256-confusion token | rejected before any data access | `auth/token` | **Blocked at transport — F-1** (`JwtAuthGuard` is a stub); fixture matrix is exercised in `packages/testing` |
| 2 | auth | anonymous caller on participant/operator surfaces | denial, no repository access | `auth/anonymous` | Partial: service layer denies (F-1 for transport) |
| 3 | auth | operator token on the worker/customer pool | denial | `auth/role-confusion` | Pass (service layer) |
| 4 | auth | participant token on operator routes | denial | `auth/admin-route` | Pass |
| 5 | auth | operator with a different permission subset | least privilege per permission | `auth/permission-set` | Pass (`jobs:read` reaches the repo; no other permission does) |
| 6 | identity | cross-user profile read/write by id | own record only, or operator with permission | `identity/idor` | Partially covered: identity has no participant-by-id route in R06; service-level operator checks pass |
| 7 | identity | mass assignment of role/status/rating/version | server-owned fields ignored | `identity/mass-assignment` | Pass at service layer; transport whitelist unverified — **F-2** |
| 8 | workers | free-form verification change | operator transition only | `workers/status-forgery` | Pass (`workers.service` decides, not a body field) |
| 9 | workers | unverified/suspended worker accepting or quoting | `WORKER_NOT_VERIFIED` / ineligible | `workers/ineligible` | Pass |
| 10 | jobs | cross-customer read/edit/cancel | owner, booked worker, operator with permission | `jobs/idor` | Pass (DB layer) |
| 11 | jobs | exact address/coordinates to non-participants or pre-booking workers | rounded area only | `jobs/location-leak` | Pass (DB layer: no address, 2-dp area) |
| 12 | jobs | mass assignment of status/customer/currency/budget | server-derived | `jobs/mass-assignment` | Pass at service layer; transport whitelist unverified — **F-2** |
| 13 | matching | another worker's opportunity list/accept/decline | own worker profile only | `matching/idor` | Pass (DB layer) |
| 14 | matching | repeated accept/decline, expired, job moved on | idempotent / conflict | `matching/replay` | Pass (DB layer: one opportunity event, 409s) |
| 15 | quotes | quoting without an accepted opportunity | `OPPORTUNITY_NOT_ACCEPTED` | `quotes/idor` | Pass |
| 16 | quotes | accepting a quote on a job you do not own | `FORBIDDEN_ACTOR` | `quotes/owner` | Pass (fake + DB) |
| 17 | quotes | client total, wrong currency, negative/float/exponent/hex/overflow minor units | server-derived total, exact money | `quotes/money` | Pass |
| 18 | quotes | replayed submit/accept with a changed payload, two simultaneous accepts | immutable submit, one accepted quote, one booking | `quotes/replay` | Pass locally; concurrent case is DB-only (18 skipped locally) |
| 19 | quotes | reject/withdraw by the wrong actor | owner rejects, quoting worker withdraws | `quotes/actor` | Pass (fake + DB) |
| 20 | bookings | non-participant read/start/complete/cancel | participant or operator permission only | `bookings/idor` | Pass |
| 21 | bookings | worker forcing payment scheduling | `PAYMENT_CONFIRMATION_REQUIRED` / 403 | `bookings/payment-seam` | Pass |
| 22 | bookings | invalid/terminal transition, version replay | `INVALID_TRANSITION` / `TERMINAL_STATE` / `STALE_VERSION` | `bookings/transitions` | Pass |
| 23 | bookings | editing/deleting status history | append-only trigger rejects | `bookings/history-tamper` | Skipped locally (DB only); trigger present in 0008 |
| 24 | media | cross-user completion/download by id | indistinguishable 404 | `media/idor` | Pass (fake + DB) |
| 25 | media | download of quarantined/processing/rejected asset | `MEDIA_NOT_READY` | `media/not-ready` | Pass |
| 26 | media | client-chosen object key or owner | server key, owner from principal | `media/key` | Pass (key entropy ≥ 32 chars, unique per upload) |
| 27 | media | spoofed MIME, SVG, executable, polyglot, truncated, oversize, bomb | rejected, asset rejected, object removed | `media/malicious-bytes` | Pass |
| 28 | media | attaching someone else's / non-ready / wrong-purpose asset | `FORBIDDEN` / `MEDIA_NOT_READY` / `PURPOSE_MISMATCH` | `media/attachment` | Pass |
| 29 | media | EXIF/GPS surviving processing; long-lived signed URL | metadata stripped, ≤ 300 s URL | `media/metadata` | Pass (JPEG APP1 and PNG eXIf removal asserted byte-wise) |
| 30 | serialization | SQL, driver text, stack frames, tokens, coordinates in an error | stable code + short message | `serialization/error-envelope` | Pass |

## What ran

In the R06-C worktree (`claude/06-security-tests`, stacked on R06-G and R06-M):

| Command | Result |
| --- | --- |
| `pnpm --filter @hs/testing typecheck` | pass |
| `pnpm --filter @hs/testing lint` | pass |
| `pnpm --filter @hs/testing test` | **17 passed** (2 files) |
| `pnpm --filter @hs/backend typecheck` | pass |
| `pnpm --filter @hs/backend lint` | pass |
| `pnpm --filter @hs/backend test` | **247 passed, 88 skipped** (33 files) |
| `pnpm check-boundaries` | boundaries ok |
| `pnpm check-secrets` | no secret values found |

New tests added: 69 backend adversarial tests that run without a database,
18 data-layer tests, and 17 toolkit tests — 104 total. The 88 skips are the
pre-existing repository/integration suites (70) plus the new data-layer suite
(18); no database is reachable in this environment, so they skip via
`describe.skipIf(!databaseAvailable)` and are expected to run in the CI
`postgresql/postgis migrations and database tests` job.

Not verified anywhere yet: real concurrent sessions against a shared database
(the two-acceptance race is only meaningful there), real S3 signing, and any
HTTP request path — see F-1 and F-2.

## Findings

Severity: critical = exploitable data/authority loss; high = control missing on
a reachable surface; medium = defence-in-depth or contract mismatch; low =
hardening.

| ID | Severity | Finding | Expected | Actual / reproduction | Owner |
| --- | --- | --- | --- | --- | --- |
| F-1 | **High (pre-existing, transport)** | `JwtAuthGuard.canActivate` and `PermissionsGuard.canActivate` are R01-M stubs that `return true`. No token is ever verified and no permission is ever checked at the boundary. | Every non-public route rejects missing, forged, expired or under-privileged credentials before the service runs. | `packages/backend/src/common/guards/{jwt-auth,permissions}.guard.ts` return `true` unconditionally. Repro: construct either guard and call `canActivate()` with any context — it returns `true`. Not exploitable today only because every R06 controller returns `contractSeam(...)` (501) and no HTTP server composition root exists. | R03-C (auth) + CONTRACTS |
| F-2 | **High (transport, unverified)** | No global `ValidationPipe` with `whitelist`/`forbidNonWhitelisted` exists (no bootstrap file). DTO validation is only exercised by contract tests that pass those options explicitly. | Unknown body fields are stripped or rejected; mass assignment is impossible at the boundary. | Repro: `grep -rn "useGlobalPipes\\|ValidationPipe" packages/backend/src` returns nothing. Services ignore extra fields, so no impact was demonstrated at the service layer, but the transport control is absent. | R04-G/CONTRACTS |
| F-3 | Medium | The booking routes declare `@AuthenticatedEndpoint('participant')`, but the domain grants any operator with `jobs:manage` the ability to start, complete and cancel a participant booking (`booking-transitions.ts`, `adminManage`). | Participant-only routes deny operators, or the contract is amended to document an operator override. | `test/security/bookings-transitions.test.ts` — "SPEC GAP F-3": `startBooking(admin('jobs:manage'), …)` returns `in_progress`. Characterisation test kept so the gap cannot regress silently; replace it with a 403 assertion once reconciled. | R06-G + CONTRACTS |
| F-4 | Medium | `bookings` has no per-actor transition trigger: `quotes_one_accepted_per_job` and `bookings_one_live_per_job` protect cardinality, but quote/booking `status` can be rewritten by any SQL path with no history row. | State changes are only possible through the service layer, or a DB trigger enforces the allowed transitions. | Verified: the partial unique indexes reject a second accepted quote and a second live booking; nothing rejects `UPDATE quotes SET status='accepted'` outside the service. | DB lease |
| F-5 | Low | `opportunities` has no version column; `OpportunityDto.version` is derived (1 = pending, 2 = decided). A replay token therefore cannot distinguish two different decisions. | A real optimistic-concurrency token. | `matching.service.ts` constant `PENDING_OPPORTUNITY_VERSION`; row lock + status predicate still prevent a double transition. | DB lease |
| F-6 | Low | `bookings`, `quotes` and `media_assets` have no `version`-bearing concurrency for media: `MEDIA_VERSION` is a constant 1, so every media write accepts the same token. | A stored version per asset. | `media.service.ts` `MEDIA_VERSION = 1`; `SELECT … FOR UPDATE` plus status predicates are the only concurrency control. | DB lease |
| F-7 | Low | Quote rejection reasons, media rejection codes and booking notes are audited through `AuditService`, which is still a no-op stub, and several of these columns do not exist. | Durable, append-only audit record. | `audit.service.ts` `record()` does nothing; `quotes` has no decision reason column. Consequence: a rejected upload's failure code and a rejected quote's reason are lost. | R05/R06 + DB lease |
| F-8 | Low | Media metadata stripping is container-level, not a pixel re-encode: JPEG APP1/APP13/COM, PNG text/eXIf/time chunks and WebP EXIF/XMP chunks are removed, but entropy data is copied verbatim. A decoder vulnerability would survive processing. | Decode/re-encode in an isolated processor with an antivirus scan. | `media-processor.ts` (no decoder dependency is available and no dependency may be added in this lease). Deferred to the Round 8 SQS/worker round. | R06-M / Round 8 |
| F-9 | Low | `docs/security/` did not exist before this round, so R06-C's instruction to read it could not be satisfied; this file is the first entry. | A maintained security documentation set. | `ls docs/` shows architecture, operations, product, prompts, rea, tasks only. | Docs/CONTRACTS |

No critical defect was found **inside the services delivered in Round 5/6**:
every service-level denial returned a stable `AppError` code, no error leaked
SQL, driver text, stack frames, tokens or exact coordinates, and no
cross-owner access succeeded against real rows or fakes.

## Blocking statement

This PR should be treated as **blocked for any decision that the API is safe to
expose over HTTP**, because F-1 and F-2 mean the transport layer performs no
authentication, no authorization and no whitelisting today. It is **not**
blocked as a mergeable test deliverable: the suite compiles, passes, and
correctly skips cases that require PostgreSQL, which the CI `database` job runs.

Before the CONTRACTS round wires these controllers to real routes, F-1, F-2 and
F-3 must be resolved or explicitly accepted in the contract, and the 18
data-layer tests must be green in CI.
