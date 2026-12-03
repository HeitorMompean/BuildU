# REA artifact register

Status: **no artifacts registered**. No APK, split APK, bundle, archive or any other application artifact has been supplied, downloaded, obtained, inspected, executed or reverse engineered for this repository. The register is intentionally empty.

This file records identities only. It must never contain binary content, extracted proprietary assets, or another person's data.

## 1. Scope

The planned targets, from `docs/rea/clean-room-plan.md` §1, are:

- FREE NOW rider, Android package `taxi.android.client`.
- FREE NOW driver, Android package `taxi.android.driver`.

A package name is not an artifact identity. Until a specific local file is supplied with provenance, nothing about either application is known to this project, and no version, hash, signer or behavior may be inferred from the package name.

## 2. Authorization gate

No row may be added to the register, and no analysis tool may be run, until all of the following are recorded:

1. The human confirms in writing that the artifact was acquired lawfully and that static analysis of it is authorized for this project.
2. The artifact is a local file supplied by the human; it is not downloaded by an agent, pulled from an untrusted mirror, or extracted from a device that is not the human's.
3. Provenance is recorded: where it came from, when it was obtained, and whether it is a store build, a beta, or a sideload.
4. The file is stored outside the repository in an ignored local artifact directory; only its metadata row is committed.
5. The analysis plan and question set are agreed (`docs/rea/question-checklist.md`); scope creep beyond those questions is a new authorization.

If any item is missing, the status stays `unresolved` and the blocker is reported, not worked around. No certificate pinning is defeated, no protection is bypassed, no account is accessed, and no live user data is collected.

## 3. Required fields per artifact

| Field                           | Meaning                                                                   |
| ------------------------------- | ------------------------------------------------------------------------- |
| `artifact_id`                   | Stable local identifier, `REA-A-0001`, assigned in registration order     |
| `target`                        | `taxi.android.client` or `taxi.android.driver` as declared, not as proven |
| `filename`                      | Exact local filename as supplied                                          |
| `size_bytes`                    | Exact file size                                                           |
| `sha256`                        | SHA-256 of the file, computed locally before any tool touches it          |
| `package_name`                  | Package identity reported by the artifact, when inspected                 |
| `version_name` / `version_code` | Version reported by the artifact, when inspected                          |
| `signing_cert_sha256`           | Signing certificate digest, when inspected; never a private key           |
| `acquisition_date`              | ISO date the human supplied the file                                      |
| `source`                        | Human-described provenance (store, device pull, vendor build)             |
| `authorization_ref`             | Where the human's written authorization is recorded                       |
| `custody_location`              | Ignored local path or evidence store, never a repository path             |
| `status`                        | `registered`, `inspected`, `quarantined`, `withdrawn`                     |
| `notes`                         | Facts only; observations belong in the evidence index                     |

## 4. Registered artifacts

| artifact_id | target | filename | size_bytes | sha256 | package_name | version | signing_cert_sha256 | acquisition_date | source | authorization_ref | custody_location | status | notes                             |
| ----------- | ------ | -------- | ---------- | ------ | ------------ | ------- | ------------------- | ---------------- | ------ | ----------------- | ---------------- | ------ | --------------------------------- |
| _(none)_    | —      | —        | —          | —      | —            | —       | —                   | —                | —      | —                 | —                | —      | No artifact supplied or inspected |

Zero rows as of 2026-12-03.

## 5. Custody and retention

- Artifacts and analysis output live in an ignored local directory; they are never committed and never attached to an issue or pull request.
- Hashes and metadata may be committed here; the artifact itself may not.
- Withdrawal: set `status` to `withdrawn`, keep the metadata row for audit, delete the local copy at the human's instruction, and mark dependent evidence as invalid in `docs/rea/evidence-index.md`.
- No artifact has been registered, so there is nothing to retain or delete today.

## 6. Cross-references

- Questions and status: `docs/rea/question-checklist.md`
- Evidence IDs and limitations: `docs/rea/evidence-index.md`
- Plan and clean-room rules: `docs/rea/clean-room-plan.md`
