import { describe, expect, it } from 'vitest';
import {
  cancelButtonLabel,
  jobRowLabel,
  nextButtonLabel,
  permissionButtonLabel,
  stepAnnouncement,
  submitButtonLabel,
} from './a11y.js';
import { makeJob } from './testing.js';

describe('accessibility labels', () => {
  it('announces draft progress and position', () => {
    expect(stepAnnouncement('service')).toBe('Step 1 of 5: Choose a service');
    expect(stepAnnouncement('location')).toBe('Step 4 of 5: Where is the job?');
  });

  it('labels the continue action per step', () => {
    expect(nextButtonLabel('details')).toBe('Continue to describe the job');
    expect(nextButtonLabel('review')).toBe('Post job');
  });

  it('announces in-flight submit and cancel states', () => {
    expect(submitButtonLabel(false)).toBe('Post job');
    expect(submitButtonLabel(true)).toContain('please wait');
    expect(cancelButtonLabel(true)).toContain('please wait');
  });

  it('describes a job row with status, title, and time', () => {
    const label = jobRowLabel(makeJob({ status: 'cancelled' }));
    expect(label).toContain('Cancelled');
    expect(label).toContain('Fix a leaking kitchen tap');
  });

  it('labels the permission action while checking', () => {
    expect(permissionButtonLabel(false)).toBe('Use my current location');
    expect(permissionButtonLabel(true)).toContain('Checking');
  });
});
