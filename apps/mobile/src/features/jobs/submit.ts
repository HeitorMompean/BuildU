import { ApiRequestError } from '../catalog/http.js';
import type { RequirementQuestion } from '../catalog/questions.js';
import type { JobsApi } from './api.js';
import { buildCreateJobPayload, type DraftErrors, type JobDraft } from './draft.js';
import { fingerprint, SubmissionGuard } from './idempotency.js';
import type { JobDto } from './types.js';

export type SubmitOutcome =
  | { readonly kind: 'submitted'; readonly job: JobDto }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'invalid'; readonly errors: DraftErrors }
  | { readonly kind: 'failed'; readonly error: unknown };

export interface SubmitInput {
  readonly draft: JobDraft;
  readonly questions: readonly RequirementQuestion[];
  readonly api: Pick<JobsApi, 'createJob'>;
  readonly guard: SubmissionGuard;
  readonly now?: number;
}

/**
 * One submit attempt. A tap while a request is in flight returns `blocked`
 * without a second request, and a transport retry reuses the same
 * Idempotency-Key so a duplicated delivery cannot create a second job.
 */
export async function submitDraft(input: SubmitInput): Promise<SubmitOutcome> {
  const built = buildCreateJobPayload(input.draft, input.questions, input.now ?? Date.now());
  if (!built.ok) return { kind: 'invalid', errors: built.errors };

  const started = input.guard.tryBegin(fingerprint(built.payload));
  if (!started.started) return { kind: 'blocked' };

  try {
    const job = await input.api.createJob(built.payload, started.key);
    input.guard.succeed();
    return { kind: 'submitted', job };
  } catch (error) {
    if (error instanceof ApiRequestError && error.retryable) input.guard.retry();
    else input.guard.reset();
    return { kind: 'failed', error };
  }
}

export type CancelOutcome =
  | { readonly kind: 'cancelled'; readonly job: JobDto }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'invalid'; readonly reason: string }
  | { readonly kind: 'failed'; readonly error: unknown };

export interface CancelInput {
  readonly api: Pick<JobsApi, 'cancelJob'>;
  readonly job: Pick<JobDto, 'id' | 'version'>;
  readonly reason: string;
  readonly guard: SubmissionGuard;
}

export const CANCEL_REASON_MIN = 3;
export const CANCEL_REASON_MAX = 500;

export async function cancelJob(input: CancelInput): Promise<CancelOutcome> {
  const reason = input.reason.trim();
  if (reason.length < CANCEL_REASON_MIN || reason.length > CANCEL_REASON_MAX) {
    return { kind: 'invalid', reason: `Give a short reason (${CANCEL_REASON_MIN}–${CANCEL_REASON_MAX} characters).` };
  }
  const payload = { version: input.job.version, reason };
  const started = input.guard.tryBegin(fingerprint({ id: input.job.id, ...payload }));
  if (!started.started) return { kind: 'blocked' };

  try {
    const job = await input.api.cancelJob(input.job.id, payload, started.key);
    input.guard.succeed();
    return { kind: 'cancelled', job };
  } catch (error) {
    if (error instanceof ApiRequestError && error.retryable) input.guard.retry();
    else input.guard.reset();
    return { kind: 'failed', error };
  }
}
