export const FEATURE = 'jobs';

export {
  CANCEL_REASON_MAX,
  CANCEL_REASON_MIN,
  cancelJob,
  submitDraft,
  type CancelInput,
  type CancelOutcome,
  type SubmitInput,
  type SubmitOutcome,
} from './submit.js';
export { createJobsApi, jobsApi, type JobsApi } from './api.js';
export {
  buildCreateJobPayload,
  buildSchedule,
  canContinue,
  DRAFT_STEPS,
  emptyDraft,
  isLastStep,
  nextStep,
  previousStep,
  STEP_TITLES,
  validateDraftStep,
  validateSchedule,
  withLocation,
  type DraftErrors,
  type DraftStep,
  type JobDraft,
} from './draft.js';
export { buildUpdatePayload, editFromJob, saveEdit, validateEdit, type JobEdit } from './edit.js';
export { describeError, type ActionableError } from './errors.js';
export { createIdempotencyKey, fingerprint, SubmissionGuard } from './idempotency.js';
export {
  createNativeLocationProvider,
  LOCATION_SCOPE,
  permissionNotice,
  validateManualLocation,
  type PermissionState,
} from './location.js';
export { hasExactLocation, jobTelemetry, locationText, locationTelemetry } from './privacy.js';
export { filterSummary, formatSchedule, statusLabel } from './format.js';
export {
  cancelButtonLabel,
  jobRowLabel,
  nextButtonLabel,
  permissionButtonLabel,
  stepAnnouncement,
  submitButtonLabel,
} from './a11y.js';
export {
  EDITABLE_JOB_STATUSES,
  isCancellable,
  isEditable,
  type CancelJobDto,
  type CreateJobDto,
  type JobDto,
  type JobLocationDto,
  type JobPageDto,
  type JobScheduleDto,
  type JobStatus,
  type JobSummaryDto,
  type JobsQuery,
  type UpdateJobDto,
} from './types.js';
