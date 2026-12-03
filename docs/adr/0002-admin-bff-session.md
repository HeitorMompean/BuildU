# ADR 0002 — Admin BFF session, CSRF and step-up authentication

- Status: Proposed
- Date: 2026-12-03
- Owner: NONE lease, R04-C (admin shell) with security review in R05-C/R06-C
- Source finding: `docs/architecture/validation-report.md` B8

## Context

`file-and-infrastructure-spec.md` §2 defines the admin application with `api/auth/[...cognito]/route.ts` and `api/bff/[...path]/route.ts`, and requires that "BFF routes never expose admin tokens to browser JavaScript". `system-architecture.md` §8 requires separate admin Cognito pools, disabled self-sign-up, TOTP MFA, and local permission checks. `data-and-api-spec.md` §6 requires step-up/recent authentication "before high-risk actions when supported by the chosen Cognito flow".

No document defines where admin tokens live, how the browser proves its session, how mutations are protected against CSRF, how logout revokes access, or which permissions require step-up. Without a decision, R04-C and R05-C could implement incompatible or unsafe designs, including storing tokens in `localStorage`.

## Decision

The BFF owns the admin session; the browser never receives a Cognito token.

1. **Login** — the admin app uses the Cognito Hosted UI with authorization code + PKCE. The callback handler exchanges the code server-side, validates the ID/access tokens (issuer, client, signature, expiry, `token_use=access`, admin group/permission claims), and rejects any principal without an active local admin record and required MFA.
2. **Session** — tokens are sealed with an environment-scoped KMS key and stored in a `__Host-` prefixed cookie with `HttpOnly; Secure; SameSite=Lax; Path=/`. The server unseals and re-validates on every request; there is no server-side session table in the pilot. Idle timeout 30 minutes, absolute lifetime 8 hours, refresh-token rotation on use.
3. **CSRF** — every state-changing BFF/admin route requires a double-submit token bound to the session, checked server-side; `SameSite=Lax` is defence in depth, not the control.
4. **Step-up** — `payments:reconcile`, `payments:refund`, `payouts:approve`, `payouts:settle`, `users:manage`, and `workers:verify` require an authentication event no older than 10 minutes (Cognito `max_age` re-authentication). The server enforces this using the token `auth_time`; the client cannot assert it.
5. **Logout and revocation** — logout clears the cookie, revokes the refresh token, and the BFF rejects sessions whose local admin is disabled or suspended on the next request.
6. **Public routes** — `open/**`, `.well-known/**` and `payments/wix/return` are served without the admin session, set `Cache-Control: no-store`, and must not read or emit the session cookie (see validation report N4).

Tokens, authorization codes and sealed session values are never logged. BFF responses are `private, no-store`.

## Consequences

- Positive: the stated "no tokens in browser JavaScript" boundary is actually enforced; CSRF and step-up have concrete, testable rules.
- Positive: no new datastore is introduced for the pilot; KMS and Cognito are already in the stack.
- Negative: KMS unseal on every request adds latency and a dependency; a cached data key with a short TTL is acceptable if documented.
- Negative: stateless sessions cannot be revoked before expiry except by rejecting the local admin record; the 8-hour cap bounds this.
- Follow-up: R06-C must add tests for CSRF rejection, step-up expiry, cookie flags, token-in-URL leakage, and public-route isolation.

## Alternatives considered

- **Tokens in browser-readable storage** — violates the manifest requirement. Rejected.
- **Server-side session table in PostgreSQL** — enables immediate revocation but adds a store, cleanup job and DB dependency to admin login. Deferred; this ADR can be superseded if revocation requirements tighten.
- **Cognito tokens in a plain HttpOnly cookie without sealing** — still readable by the server but not integrity-protected against tampering; sealing is cheap and reuses KMS. Rejected.
- **Per-request token exchange with a client secret** — the admin app is a confidential client, but this adds a secret to the BFF runtime without removing the session need. Not adopted.

## Resolution

R04-C implements this design or returns with a documented alternative. R05-C and R06-C verify it. Any change to the cookie, CSRF or step-up rules requires a new ADR.
