import { describe, expect, it } from 'vitest';
import { buildUpdatePayload, editFromJob, validateEdit } from './edit.js';
import { makeJob } from './testing.js';

const NOW = Date.parse('2026-12-05T00:00:00.000Z');
const job = makeJob({
  version: 4,
  schedule: { startAt: '2030-01-02T09:00:00.000Z', endAt: null, flexibility: 'fixed' },
});

describe('editFromJob', () => {
  it('copies only the editable fields', () => {
    expect(editFromJob(job)).toEqual({
      title: 'Fix a leaking kitchen tap',
      description: 'The cold tap under the kitchen sink drips constantly.',
      startAt: '2030-01-02T09:00:00.000Z',
      endAt: '',
      flexibility: 'fixed',
    });
  });
});

describe('validateEdit', () => {
  it('shares the create-flow field rules', () => {
    const errors = validateEdit(
      { ...editFromJob(job), title: 'Tap', description: 'short' },
      NOW,
    );
    expect(errors.title).toBeDefined();
    expect(errors.description).toBeDefined();
  });

  it('rejects a start time in the past', () => {
    const errors = validateEdit({ ...editFromJob(job), startAt: '2020-01-01T09:00' }, NOW);
    expect(errors.startAt).toContain('future');
  });
});

describe('buildUpdatePayload', () => {
  it('sends the observed version so a stale edit cannot overwrite', () => {
    const result = buildUpdatePayload(job, {
      ...editFromJob(job),
      title: '  Fix two leaking taps  ',
    }, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.version).toBe(4);
    expect(result.payload.title).toBe('Fix two leaking taps');
    expect(result.payload.schedule?.startAt).toBe('2030-01-02T09:00:00.000Z');
  });

  it('does not produce a payload for an invalid edit', () => {
    const result = buildUpdatePayload(job, { ...editFromJob(job), startAt: '' }, NOW);
    expect(result.ok).toBe(false);
  });
});
