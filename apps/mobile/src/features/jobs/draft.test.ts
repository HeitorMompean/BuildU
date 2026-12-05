import { describe, expect, it } from 'vitest';
import {
  buildCreateJobPayload,
  buildSchedule,
  canContinue,
  DRAFT_STEPS,
  emptyDraft,
  isLastStep,
  nextStep,
  previousStep,
  stepIndex,
  validateDraftStep,
  validateSchedule,
  type JobDraft,
} from './draft.js';

const NOW = Date.parse('2026-12-05T00:00:00.000Z');

function completeDraft(overrides: Partial<JobDraft> = {}): JobDraft {
  return {
    ...emptyDraft(),
    serviceId: '33333333-3333-4333-8333-333333333333',
    serviceName: 'Emergency leak repair',
    requirementSchemaVersion: '2026-01',
    title: 'Fix a leaking kitchen tap',
    description: 'The cold tap under the kitchen sink drips constantly.',
    startAt: '2030-01-02T09:00',
    flexibility: 'flexible',
    location: {
      addressLine1: '1 Test Street',
      city: 'London',
      postcode: 'E1 6AN',
      latitude: 51.5,
      longitude: -0.12,
    },
    ...overrides,
  };
}

describe('draft steps', () => {
  it('walks forward and backward in the documented order', () => {
    expect(DRAFT_STEPS).toEqual(['service', 'details', 'schedule', 'location', 'review']);
    expect(stepIndex('review')).toBe(4);
    expect(nextStep('service')).toBe('details');
    expect(nextStep('review')).toBeNull();
    expect(previousStep('service')).toBeNull();
    expect(previousStep('details')).toBe('service');
    expect(isLastStep('review')).toBe(true);
  });

  it('blocks a draft with no service chosen', () => {
    const errors = validateDraftStep('service', emptyDraft(), [], NOW);
    expect(errors.serviceId).toBeDefined();
    expect(canContinue('service', emptyDraft(), [], NOW)).toBe(false);
  });

  it('carries earlier-step failures into later steps', () => {
    const draft = completeDraft({ title: 'Tap' });
    expect(validateDraftStep('details', draft, [], NOW).title).toBeDefined();
    expect(validateDraftStep('review', draft, [], NOW).title).toBeDefined();
  });
});

describe('details validation', () => {
  it('requires a title of 5-120 characters and a description of at least 20', () => {
    const draft = completeDraft({ title: 'Hi', description: 'Too short' });
    const errors = validateDraftStep('details', draft, [], NOW);
    expect(errors.title).toContain('5–120');
    expect(errors.description).toContain('20–4000');
  });

  it('accepts a complete description', () => {
    const draft = completeDraft();
    expect(validateDraftStep('details', draft, [], NOW)).toEqual({});
  });
});

describe('schedule validation', () => {
  it('rejects missing, past, and inverted windows', () => {
    expect(validateSchedule({ startAt: '', endAt: '' }, NOW).startAt).toBeDefined();
    expect(validateSchedule({ startAt: '2026-01-01T09:00', endAt: '' }, NOW).startAt).toBeDefined();
    expect(
      validateSchedule({ startAt: '2030-01-02T09:00', endAt: '2030-01-02T08:00' }, NOW).endAt,
    ).toBeDefined();
    expect(validateSchedule({ startAt: 'junk', endAt: '' }, NOW).startAt).toBeDefined();
  });

  it('accepts a future window and builds an ISO schedule', () => {
    expect(validateSchedule({ startAt: '2030-01-02T09:00', endAt: '2030-01-02T11:00' }, NOW)).toEqual({});
    const schedule = buildSchedule({
      startAt: '2030-01-02T09:00',
      endAt: '',
      flexibility: 'fixed',
    });
    expect(schedule).toEqual({
      startAt: new Date('2030-01-02T09:00').toISOString(),
      endAt: null,
      flexibility: 'fixed',
    });
  });
});

describe('buildCreateJobPayload', () => {
  it('reports field errors instead of sending an incomplete draft', () => {
    const result = buildCreateJobPayload(emptyDraft(), [], NOW);
    expect(result.ok).toBe(false);
  });

  it('trims user input, converts the schedule, and omits empty requirements', () => {
    const result = buildCreateJobPayload(
      completeDraft({ title: '  Fix a leaking kitchen tap  ', answers: { access: '  ' } }),
      [],
      NOW,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.title).toBe('Fix a leaking kitchen tap');
    expect(result.payload.schedule.startAt).toBe(new Date('2030-01-02T09:00').toISOString());
    expect(result.payload.schedule.flexibility).toBe('flexible');
    expect(result.payload.requirements).toBeUndefined();
    expect(result.payload.location.latitude).toBe(51.5);
    expect(result.payload.budget).toBeUndefined();
  });

  it('includes answered catalog questions', () => {
    const result = buildCreateJobPayload(completeDraft({ answers: { parking: 'Yes' } }), [], NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.requirements).toEqual({ parking: 'Yes' });
  });

  it('refuses to submit without a location', () => {
    const result = buildCreateJobPayload(completeDraft({ location: null }), [], NOW);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.location).toBeDefined();
  });
});
