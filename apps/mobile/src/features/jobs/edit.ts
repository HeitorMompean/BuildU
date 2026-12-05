import type { JobsApi } from './api.js';
import { buildSchedule, validateSchedule, validateDraftStep, type DraftErrors } from './draft.js';
import type { JobDto, UpdateJobDto } from './types.js';

/** The editable slice of a job; version always comes from the loaded job. */
export interface JobEdit {
  readonly title: string;
  readonly description: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly flexibility: 'fixed' | 'flexible';
}

export function editFromJob(job: JobDto): JobEdit {
  return {
    title: job.title,
    description: job.description,
    startAt: job.schedule.startAt,
    endAt: job.schedule.endAt ?? '',
    flexibility: job.schedule.flexibility,
  };
}

export function validateEdit(edit: JobEdit, now: number = Date.now()): DraftErrors {
  const errors: DraftErrors = {};
  const draftLike = {
    serviceId: 'set',
    serviceName: null,
    requirementSchemaVersion: null,
    title: edit.title,
    description: edit.description,
    answers: {},
    startAt: edit.startAt,
    endAt: edit.endAt,
    location: null,
    flexibility: edit.flexibility,
  };
  const details = validateDraftStep('details', draftLike, [], now);
  delete details['location'];
  delete details['serviceId'];
  Object.assign(errors, details);
  Object.assign(errors, validateSchedule(edit, now));
  return errors;
}

export type UpdatePayloadResult =
  | { readonly ok: true; readonly payload: UpdateJobDto }
  | { readonly ok: false; readonly errors: DraftErrors };

export function buildUpdatePayload(
  job: Pick<JobDto, 'version'>,
  edit: JobEdit,
  now: number = Date.now(),
): UpdatePayloadResult {
  const errors = validateEdit(edit, now);
  const schedule = buildSchedule(edit);
  if (!schedule) errors.startAt = 'Choose the date and time the job should start.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    payload: {
      version: job.version,
      title: edit.title.trim(),
      description: edit.description.trim(),
      schedule: schedule as NonNullable<UpdateJobDto['schedule']>,
    },
  };
}

export type EditOutcome =
  | { readonly kind: 'saved'; readonly job: JobDto }
  | { readonly kind: 'invalid'; readonly errors: DraftErrors }
  | { readonly kind: 'failed'; readonly error: unknown };

export async function saveEdit(input: {
  readonly api: Pick<JobsApi, 'updateJob'>;
  readonly job: Pick<JobDto, 'id' | 'version'>;
  readonly edit: JobEdit;
  readonly now?: number;
}): Promise<EditOutcome> {
  const built = buildUpdatePayload(input.job, input.edit, input.now ?? Date.now());
  if (!built.ok) return { kind: 'invalid', errors: built.errors };
  try {
    return { kind: 'saved', job: await input.api.updateJob(input.job.id, built.payload) };
  } catch (error) {
    return { kind: 'failed', error };
  }
}
