# REA evidence index

Status: **no evidence exists**. No artifact has been registered, no analysis tool has been run, and no Evidence ID has been issued. This index is a schema plus a statement of limitations, not a findings log.

No claim in this repository about FREE NOW — its screens, states, permissions, network behavior, payments, or runtime behavior — is supported by evidence. The REA position remains `unresolved` per `docs/rea/clean-room-plan.md` §6.

## 1. Evidence model

Every entry must be reproducible from the registered artifact and its digest. Observations, inferences and unknowns are separate fields and are never merged into a single "finding".

| Field             | Meaning                                                                            |
| ----------------- | ---------------------------------------------------------------------------------- |
| `evidence_id`     | `REA-E-0001`, assigned in creation order                                           |
| `artifact_id`     | Foreign key into `docs/rea/artifact-register.md`                                   |
| `artifact_sha256` | Digest of the exact artifact analysed; an entry is invalid if the artifact changes |
| `question_id`     | `Q1`–`Q5` from `docs/rea/question-checklist.md`                                    |
| `tool`            | Tool name and exact version used                                                   |
| `query`           | The class, method, manifest selector or archive path that was inspected            |
| `observation`     | `observed` — a factual excerpt or declaration, with a minimal excerpt reference    |
| `inference`       | `inferred` — interpretation, explicitly labelled, or empty                         |
| `unknown`         | What the observation does not establish (for example server behavior)              |
| `limitation`      | Tool limitations, obfuscation, missing branches, coverage gaps                     |
| `coverage`        | What part of the artifact was searched and what was not                            |
| `captured_at`     | ISO timestamp of the analysis                                                      |
| `review`          | Product/security review status before any inference becomes a requirement          |

Evidence bundles and raw output live in the ignored local artifact directory. Only the minimum factual excerpt needed to support an entry may appear here.

## 2. Evidence table

| evidence_id | artifact_id | artifact_sha256 | question_id | tool | query | observation | inference | unknown | limitation | coverage | captured_at | review |
| ----------- | ----------- | --------------- | ----------- | ---- | ----- | ----------- | --------- | ------- | ---------- | -------- | ----------- | ------ |
| _(none)_    | —           | —               | —           | —    | —     | —           | —         | —       | —          | —        | —           | —      |

Zero entries as of 2026-12-03.

## 3. Limitations of the current position

- No artifact: there is no digest, so no evidence can be tied to a version. Any future entry must record the digest at capture time.
- No tool verification: the Android provider described in `docs/rea/clean-room-plan.md` §3 has not been confirmed present, and its Java 17+/JADX requirements have not been checked in this environment. Unavailable tooling is a blocker to record, not a reason to install unrelated software.
- Static analysis cannot establish server behavior, remote configuration, other users' experience, or whether a declared code path executes.
- Absence of a string or class is not evidence of absence: obfuscation, dynamic loading and server-driven UI can hide behavior.
- No runtime, network or sandbox observation has been made or is authorized.

## 4. Coverage

| Area                  | Searched | Notes                                        |
| --------------------- | -------- | -------------------------------------------- |
| Rider artifact        | no       | no artifact registered                       |
| Driver artifact       | no       | no artifact registered                       |
| Manifest declarations | no       | requires a registered artifact               |
| Classes/methods       | no       | requires an artifact and confirmed tooling   |
| Resources/archive     | no       | requires an artifact and a declared question |

## 5. Change control

- An evidence entry is immutable once cited; corrections are new entries that reference and supersede the old ID.
- If an artifact is withdrawn, its entries are marked `invalidated` with the reason and the dependent question returns to `Unresolved`.
- Inferences never become requirements directly: they pass through `product-lessons.md` and product/security review, and the implementation must remain original.
