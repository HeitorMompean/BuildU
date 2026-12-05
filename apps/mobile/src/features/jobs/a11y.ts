import { formatSchedule, statusLabel } from './format.js';
import { DRAFT_STEPS, STEP_TITLES, stepIndex, type DraftStep } from './draft.js';
import type { JobSummaryDto } from './types.js';

/** Screen-reader announcement for the draft progress. */
export function stepAnnouncement(step: DraftStep): string {
  return `Step ${stepIndex(step) + 1} of ${DRAFT_STEPS.length}: ${STEP_TITLES[step]}`;
}

export function nextButtonLabel(step: DraftStep): string {
  return step === 'review' ? 'Post job' : `Continue to ${STEP_TITLES[step].toLowerCase()}`;
}

export function submitButtonLabel(submitting: boolean): string {
  return submitting ? 'Posting your job, please wait' : 'Post job';
}

export function jobRowLabel(job: JobSummaryDto): string {
  return `${statusLabel(job.status)}. ${job.title}. ${formatSchedule(job.schedule)}`;
}

export function fieldErrorLabel(field: string, message: string | undefined): string | undefined {
  return message === undefined ? undefined : `${field}: ${message}`;
}

export function permissionButtonLabel(requesting: boolean): string {
  return requesting ? 'Checking location permission' : 'Use my current location';
}

export function cancelButtonLabel(cancelling: boolean): string {
  return cancelling ? 'Cancelling the job, please wait' : 'Cancel job';
}
