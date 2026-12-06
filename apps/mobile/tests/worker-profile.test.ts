import { describe, expect, it } from 'vitest';

import {
  MAX_RADIUS_METERS,
  availabilitySummary,
  formatMinutes,
  hasErrors,
  parseCoordinate,
  parseTimeOfDay,
  validateAvailabilityDraft,
  validateProfileDraft,
  validateServiceAreaDraft,
  workerEligibility,
  type Availability,
  type WorkerProfile,
} from '../src/features/workers/index.js';

const PROFILE: WorkerProfile = {
  id: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  displayName: 'Sam the builder',
  bio: null,
  skillIds: ['33333333-3333-4333-8333-333333333333'],
  verificationStatus: 'verified',
  ratingAverage: null,
  ratingCount: 0,
  serviceArea: { latitude: 51.5, longitude: -0.12, radiusMeters: 25_000 },
  updatedAt: '2026-05-01T10:00:00.000Z',
  version: 3,
};

describe('profile validation', () => {
  it('accepts a valid draft', () => {
    expect(
      validateProfileDraft({ displayName: 'Sam', bio: 'Ten years of fencing.', skillIds: ['a'] }),
    ).toEqual({});
  });

  it('requires a name and at least one service', () => {
    const errors = validateProfileDraft({ displayName: ' ', bio: '', skillIds: [] });
    expect(errors['displayName']).toBeDefined();
    expect(errors['skillIds']).toBeDefined();
  });

  it('bounds the introduction', () => {
    const errors = validateProfileDraft({
      displayName: 'Sam',
      bio: 'x'.repeat(1_001),
      skillIds: ['a'],
    });
    expect(errors['bio']).toMatch(/under 1000/);
  });
});

describe('service area validation', () => {
  it('parses coordinates with bounded precision', () => {
    expect(parseCoordinate('51.5074', 90)).toBeCloseTo(51.5074);
    expect(parseCoordinate('-0.1278', 180)).toBeCloseTo(-0.1278);
    expect(parseCoordinate('91', 90)).toBeNull();
    expect(parseCoordinate('51.50740000', 90)).toBeNull();
    expect(parseCoordinate('abc', 90)).toBeNull();
  });

  it('requires a radius within policy bounds', () => {
    const tooSmall = validateServiceAreaDraft({
      latitude: '51.5',
      longitude: '-0.12',
      radiusMeters: '500',
    });
    expect(tooSmall['radiusMeters']).toMatch(/between/);
    const tooLarge = validateServiceAreaDraft({
      latitude: '51.5',
      longitude: '-0.12',
      radiusMeters: String(MAX_RADIUS_METERS + 1),
    });
    expect(tooLarge['radiusMeters']).toMatch(/between/);
    expect(
      hasErrors(
        validateServiceAreaDraft({ latitude: '51.5', longitude: '-0.12', radiusMeters: '25000' }),
      ),
    ).toBe(false);
  });
});

describe('availability validation', () => {
  it('parses HH:MM into minutes', () => {
    expect(parseTimeOfDay('09:30')).toBe(570);
    expect(parseTimeOfDay('24:00')).toBe(1440);
    expect(parseTimeOfDay('9:5')).toBeNull();
    expect(parseTimeOfDay('25:00')).toBeNull();
    expect(parseTimeOfDay('09:60')).toBeNull();
    expect(formatMinutes(570)).toBe('09:30');
  });

  it('rejects windows that end before they start', () => {
    const errors = validateAvailabilityDraft({
      timezone: 'Europe/London',
      windows: [{ dayOfWeek: 1, startMinute: '17:00', endMinute: '09:00' }],
    });
    expect(errors['windows.0.endMinute']).toBeDefined();
  });

  it('rejects overlapping windows on the same day', () => {
    const errors = validateAvailabilityDraft({
      timezone: 'Europe/London',
      windows: [
        { dayOfWeek: 1, startMinute: '09:00', endMinute: '12:00' },
        { dayOfWeek: 1, startMinute: '11:00', endMinute: '15:00' },
      ],
    });
    expect(errors['windows.day.1']).toMatch(/cannot overlap/);
  });

  it('accepts adjacent windows and different days', () => {
    const errors = validateAvailabilityDraft({
      timezone: 'Europe/London',
      windows: [
        { dayOfWeek: 1, startMinute: '09:00', endMinute: '12:00' },
        { dayOfWeek: 1, startMinute: '12:00', endMinute: '15:00' },
        { dayOfWeek: 2, startMinute: '09:00', endMinute: '12:00' },
      ],
    });
    expect(errors).toEqual({});
  });

  it('rejects an out-of-range day and a missing timezone', () => {
    const errors = validateAvailabilityDraft({
      timezone: ' ',
      windows: [{ dayOfWeek: 9, startMinute: '09:00', endMinute: '10:00' }],
    });
    expect(errors['timezone']).toBeDefined();
    expect(errors['windows.0.dayOfWeek']).toBeDefined();
  });
});

describe('eligibility', () => {
  it('requires verification before work can be accepted', () => {
    expect(workerEligibility(PROFILE).canReceiveOpportunities).toBe(true);
    expect(
      workerEligibility({ ...PROFILE, verificationStatus: 'pending' }).canReceiveOpportunities,
    ).toBe(false);
    expect(
      workerEligibility({ ...PROFILE, verificationStatus: 'suspended' }).reason,
    ).toMatch(/Verify/);
  });

  it('requires a service area', () => {
    const result = workerEligibility({ ...PROFILE, serviceArea: null });
    expect(result.canReceiveOpportunities).toBe(false);
    expect(result.reason).toMatch(/service area/i);
  });

  it('summarises availability', () => {
    const empty: Availability = { timezone: 'Europe/London', windows: [], updatedAt: '', version: 1 };
    expect(availabilitySummary(empty)).toBe('No availability set');
    expect(
      availabilitySummary({
        ...empty,
        windows: [
          { dayOfWeek: 1, startMinute: 540, endMinute: 720 },
          { dayOfWeek: 1, startMinute: 720, endMinute: 900 },
        ],
      }),
    ).toBe('2 windows across 1 day');
  });
});
