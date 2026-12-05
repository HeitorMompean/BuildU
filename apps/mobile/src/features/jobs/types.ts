import type { paths } from '@hs/api-client';

/** Job contract types derived from the generated OpenAPI `paths`. */
export type JobDto =
  paths['/v1/jobs/{id}']['get']['responses'][200]['content']['application/json'];

export type JobSummaryDto =
  paths['/v1/jobs']['get']['responses'][200]['content']['application/json']['items'][number];

export type JobPageDto =
  paths['/v1/jobs']['get']['responses'][200]['content']['application/json'];

export type CreateJobDto =
  paths['/v1/jobs']['post']['requestBody']['content']['application/json'];

export type UpdateJobDto =
  paths['/v1/jobs/{id}']['patch']['requestBody']['content']['application/json'];

export type CancelJobDto =
  paths['/v1/jobs/{id}/cancel']['post']['requestBody']['content']['application/json'];

export type JobStatus = JobDto['status'];
export type JobScheduleDto = JobDto['schedule'];
export type JobLocationDto = JobDto['location'];
export type JobLocationInputDto = CreateJobDto['location'];
export type MoneyDto = NonNullable<CreateJobDto['budget']>;
export type JobsQuery = NonNullable<paths['/v1/jobs']['get']['parameters']['query']>;

/** States in which the owner may still edit or cancel a job. */
export const EDITABLE_JOB_STATUSES: readonly JobStatus[] = [
  'draft',
  'open',
  'matching',
  'awaiting_quote_selection',
];

export function isEditable(status: JobStatus): boolean {
  return EDITABLE_JOB_STATUSES.includes(status);
}

export function isCancellable(status: JobStatus): boolean {
  return EDITABLE_JOB_STATUSES.includes(status);
}
