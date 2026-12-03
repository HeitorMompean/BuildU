# ADR 0003 — Media processing and scanning runtime

- Status: Proposed
- Date: 2026-12-03
- Owner: NONE lease, R06-M (media backend) with ROOT approval for any dependency
- Source finding: `docs/architecture/validation-report.md` B7

## Context

`file-and-infrastructure-spec.md` §6 requires a private, versioned bucket with quarantine and processed prefixes, byte-level type detection, EXIF/GPS stripping, rejection of SVG/executables/polyglots/decompression bombs, and: "Objects remain quarantined until processing/scanning completes. Only `ready` assets can receive short-lived authorized downloads."

The manifest names `packages/backend/src/modules/media/media-processor.ts` but no runtime. The fixed stack (`system-architecture.md` §2) has ECS/Fargate, SQS and S3; Lambda and third-party scanning services are not included. Nothing defines timeouts, retry limits, poison-message handling, or which process may move an object from quarantine to ready.

## Decision

Media processing runs in the existing SQS-driven ECS worker, not in the API request path and not in a new runtime.

1. `POST /v1/media/{id}/complete` records the uploaded object and enqueues a `media.process` message on `hs-<environment>-domain-jobs` (or a dedicated `hs-<environment>-media-processing` queue if measured volume justifies it in R06-M). The message carries the media ID and object key, never a signed URL.
2. The worker downloads from the quarantine prefix, enforces the 10 MiB and content-type limits on actual bytes, strips metadata, and runs the scanner selected in R06-M. Any scanner dependency must be pinned and approved by the ROOT leaseholder before use; no network call to a third-party scanning API is introduced by this ADR.
3. State transitions are `quarantine -> processing -> ready | rejected`, written transactionally with an audit event. Only the worker moves an object to the processed prefix; the API never marks an asset ready directly.
4. Retries use the existing SQS redrive policy (`maxReceiveCount=5`) and DLQ; a rejected asset is a terminal business outcome, not a retry.
5. Downloads are authorized short-lived signed URLs issued only for `ready` assets, with `Content-Disposition` and `Content-Type` set from the detected type.

## Consequences

- Positive: no new compute, scanning failure cannot block API event loops, and DLQ/poison handling already exists.
- Positive: the quarantine boundary stays server-side and testable.
- Negative: worker task size (1024 CPU / 2048 MiB) must accommodate the chosen scanner; R06-M must measure and report memory/time, and ROOT may need to adjust the task definition.
- Negative: a compromised worker can read quarantined objects by design; the task role remains scoped to the bucket prefixes it needs.
- Follow-up: R06-M owns the scanner choice, resource measurement, and tests for polyglots, oversize input, EXIF stripping, and DLQ behavior.

## Alternatives considered

- **Lambda triggered by S3** — excluded from the fixed stack and would add a second deployment/runtime model. Rejected without an ADR to add Lambda.
- **Third-party scanning API** — new vendor, credentials, data-processing agreement and egress; out of scope for the pilot and requires a human decision. Rejected.
- **Synchronous processing in the API request** — unbounded request time and memory, DoS surface, and violates the "quarantine until processed" model. Rejected.
- **No scanning, format checks only** — does not satisfy §6's "processing/scanning completes" or the pilot's malicious-media threat. Rejected.

## Resolution

R06-M implements this design after confirming worker resources and the scanner dependency with ROOT. If a dedicated queue is added, R02-M/ROOT provisions it; the message contract stays the same.
