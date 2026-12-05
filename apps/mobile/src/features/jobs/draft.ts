import type { RequirementAnswers, RequirementQuestion } from '../catalog/questions.js';
import { validateAnswers } from '../catalog/questions.js';
import type { CreateJobDto, JobLocationInputDto, JobScheduleDto } from './types.js';

export const DRAFT_STEPS = ['service', 'details', 'schedule', 'location', 'review'] as const;
export type DraftStep = (typeof DRAFT_STEPS)[number];

export const STEP_TITLES: Readonly<Record<DraftStep, string>> = {
  service: 'Choose a service',
  details: 'Describe the job',
  schedule: 'Pick a time',
  location: 'Where is the job?',
  review: 'Review and post',
};

export interface JobDraft {
  readonly serviceId: string | null;
  readonly serviceName: string | null;
  readonly requirementSchemaVersion: string | null;
  readonly title: string;
  readonly description: string;
  readonly answers: RequirementAnswers;
  readonly startAt: string;
  readonly flexibility: 'fixed' | 'flexible';
  readonly endAt: string;
  readonly location: JobLocationInputDto | null;
}

export const TITLE_MIN = 5;
export const TITLE_MAX = 120;
export const DESCRIPTION_MIN = 20;
export const DESCRIPTION_MAX = 4000;

export type DraftField =
  | 'serviceId'
  | 'title'
  | 'description'
  | 'answers'
  | 'startAt'
  | 'endAt'
  | 'location';

export type DraftErrors = Partial<Record<DraftField, string>>;

export function emptyDraft(): JobDraft {
  return {
    serviceId: null,
    serviceName: null,
    requirementSchemaVersion: null,
    title: '',
    description: '',
    answers: {},
    startAt: '',
    flexibility: 'fixed',
    endAt: '',
    location: null,
  };
}

export function stepIndex(step: DraftStep): number {
  return DRAFT_STEPS.indexOf(step);
}

export function nextStep(step: DraftStep): DraftStep | null {
  return DRAFT_STEPS[stepIndex(step) + 1] ?? null;
}

export function previousStep(step: DraftStep): DraftStep | null {
  const index = stepIndex(step);
  return index > 0 ? DRAFT_STEPS[index - 1] ?? null : null;
}

export function isLastStep(step: DraftStep): boolean {
  return step === 'review';
}

function parseInstant(value: string): number | null {
  if (value.trim().length === 0) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function validateSchedule(
  draft: Pick<JobDraft, 'startAt' | 'endAt'>,
  now: number = Date.now(),
): DraftErrors {
  const errors: DraftErrors = {};
  const start = parseInstant(draft.startAt);
  if (start === null) {
    errors.startAt = 'Choose the date and time the job should start.';
  } else if (start <= now) {
    errors.startAt = 'The start time must be in the future.';
  }
  if (draft.endAt.trim().length > 0) {
    const end = parseInstant(draft.endAt);
    if (end === null) {
      errors.endAt = 'Enter a valid end time or leave it empty.';
    } else if (start !== null && end <= start) {
      errors.endAt = 'The end time must be after the start time.';
    }
  }
  return errors;
}

export function validateDraftStep(
  step: DraftStep,
  draft: JobDraft,
  questions: readonly RequirementQuestion[],
  now: number = Date.now(),
): DraftErrors {
  const errors: DraftErrors = {};
  if (DRAFT_STEPS.indexOf('service') <= DRAFT_STEPS.indexOf(step) && draft.serviceId === null) {
    errors.serviceId = 'Choose the service you need.';
  }
  if (DRAFT_STEPS.indexOf('details') <= DRAFT_STEPS.indexOf(step)) {
    const title = draft.title.trim();
    if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
      errors.title = `Give the job a title of ${TITLE_MIN}–${TITLE_MAX} characters.`;
    }
    const description = draft.description.trim();
    if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
      errors.description = `Describe the job in ${DESCRIPTION_MIN}–${DESCRIPTION_MAX} characters.`;
    }
    const answerErrors = validateAnswers(questions, draft.answers);
    if (Object.keys(answerErrors).length > 0) {
      errors.answers = 'Answer the required service questions.';
    }
  }
  if (DRAFT_STEPS.indexOf('schedule') <= DRAFT_STEPS.indexOf(step)) {
    Object.assign(errors, validateSchedule(draft, now));
  }
  if (DRAFT_STEPS.indexOf('location') <= DRAFT_STEPS.indexOf(step) && draft.location === null) {
    errors.location = 'Add the address where the work happens.';
  }
  return errors;
}

export function canContinue(
  step: DraftStep,
  draft: JobDraft,
  questions: readonly RequirementQuestion[],
  now: number = Date.now(),
): boolean {
  return Object.keys(validateDraftStep(step, draft, questions, now)).length === 0;
}

export function buildSchedule(
  draft: Pick<JobDraft, 'startAt' | 'endAt' | 'flexibility'>,
): JobScheduleDto | null {
  const start = parseInstant(draft.startAt);
  if (start === null) return null;
  const end = parseInstant(draft.endAt);
  return {
    startAt: new Date(start).toISOString(),
    endAt: end === null ? null : new Date(end).toISOString(),
    flexibility: draft.flexibility,
  };
}

export type CreatePayloadResult =
  | { readonly ok: true; readonly payload: CreateJobDto }
  | { readonly ok: false; readonly errors: DraftErrors };

/**
 * Builds the exact `CreateJobDto`. The API validates again; this only avoids
 * sending an obviously incomplete draft, never a different price or identity.
 */
export function buildCreateJobPayload(
  draft: JobDraft,
  questions: readonly RequirementQuestion[],
  now: number = Date.now(),
): CreatePayloadResult {
  const errors = validateDraftStep('review', draft, questions, now);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const schedule = buildSchedule(draft);
  if (!schedule || !draft.location || !draft.serviceId) {
    return { ok: false, errors: { location: 'Add the address where the work happens.' } };
  }
  const requirements = Object.fromEntries(
    Object.entries(draft.answers)
      .map(([key, value]) => [key, value.trim()] as const)
      .filter(([, value]) => value.length > 0),
  );
  return {
    ok: true,
    payload: {
      serviceId: draft.serviceId,
      title: draft.title.trim(),
      description: draft.description.trim(),
      schedule,
      location: draft.location,
      ...(Object.keys(requirements).length > 0 ? { requirements } : {}),
    },
  };
}

/** Applies a location chosen outside the form (manual entry or provider). */
export function withLocation(draft: JobDraft, location: JobLocationInputDto): JobDraft {
  return { ...draft, location };
}
