import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RANKING_WEIGHTS,
  evaluateEligibility,
  haversineKm,
  rankCandidates,
  unsafeId,
  type AvailabilityWindow,
  type WorkerId,
  type WorkerProfile,
} from '../src/index.js';
import { unsafeInstant } from '../src/common/time.js';

const AT = unsafeInstant('2026-01-01T08:00:00.000Z');
const START = unsafeInstant('2026-01-02T09:00:00.000Z');
const END = unsafeInstant('2026-01-02T12:00:00.000Z');

const WORKER_ID = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3301');
const WORKER_B = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3302');
const WORKER_C = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3303');

const WINDOW: AvailabilityWindow = { start: AT, end: unsafeInstant('2026-01-03T00:00:00.000Z') };

function worker(overrides: Partial<WorkerProfile> = {}): WorkerProfile {
  return {
    id: WORKER_ID,
    skills: ['fence'],
    verification: 'verified',
    serviceArea: { center: { lat: 0, lng: 0 }, radiusKm: 20 },
    availability: [WINDOW],
    activeOpportunities: 0,
    maxActiveOpportunities: 3,
    ...overrides,
  };
}

const job = {
  requiredSkill: 'fence',
  location: { lat: 0.01, lng: 0 },
  maxDistanceKm: 10,
  schedule: { start: START, end: END },
};

describe('haversineKm', () => {
  it('measures a degree of latitude consistently', () => {
    const km = haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(km).toBeGreaterThan(110);
    expect(km).toBeLessThan(112);
    expect(haversineKm({ lat: 5, lng: 5 }, { lat: 5, lng: 5 })).toBe(0);
  });
});

describe('evaluateEligibility', () => {
  it('accepts a verified, skilled, available worker inside both radii', () => {
    const result = evaluateEligibility(worker(), job);
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.distanceKm).toBeCloseTo(1.11, 2);
  });

  it('reports verification states distinctly', () => {
    expect(evaluateEligibility(worker({ verification: 'suspended' }), job).reasons).toContain('suspended');
    expect(evaluateEligibility(worker({ verification: 'pending' }), job).reasons).toContain(
      'verification_pending',
    );
    expect(evaluateEligibility(worker({ verification: 'rejected' }), job).reasons).toContain(
      'not_verified',
    );
  });

  it('reports skill, capacity, availability, and service-area failures', () => {
    expect(evaluateEligibility(worker({ skills: ['plumbing'] }), job).reasons).toContain('missing_skill');
    expect(
      evaluateEligibility(worker({ activeOpportunities: 3, maxActiveOpportunities: 3 }), job).reasons,
    ).toContain('at_capacity');
    expect(evaluateEligibility(worker({ availability: [] }), job).reasons).toContain(
      'schedule_unavailable',
    );
    expect(
      evaluateEligibility(worker({ serviceArea: { center: { lat: 0, lng: 0 }, radiusKm: 0.1 } }), job)
        .reasons,
    ).toContain('outside_service_area');
    const noAreaWorker: WorkerProfile = {
      id: WORKER_ID,
      skills: ['fence'],
      verification: 'verified',
      availability: [WINDOW],
      activeOpportunities: 0,
      maxActiveOpportunities: 3,
    };
    const noArea = evaluateEligibility(noAreaWorker, job);
    expect(noArea.reasons).toContain('no_service_area');
    expect(noArea.distanceKm).toBeUndefined();
  });

  it('enforces the job maximum distance independently of the service area', () => {
    const result = evaluateEligibility(worker(), { ...job, maxDistanceKm: 0.5 });
    expect(result.eligible).toBe(false);
    expect(result.reasons).toContain('beyond_max_distance');
  });

  it('rejects a negative injected distance as invalid', () => {
    const result = evaluateEligibility(worker(), job, { distanceKm: () => -1 });
    expect(result.eligible).toBe(false);
    expect(result.reasons).toContain('invalid_distance');
  });
});

describe('rankCandidates', () => {
  const base = {
    candidate: {
      workerId: WORKER_ID,
      distanceKm: 1,
      rating: 5,
      completedJobs: 10,
      availabilityFit: 1,
      activeOpportunities: 0,
      maxActiveOpportunities: 5,
    },
  };

  it('ranks closer, better-rated, less-loaded workers first with stable scores', () => {
    const input = {
      maxDistanceKm: 10,
      candidates: [
        { ...base.candidate, workerId: WORKER_C, distanceKm: 8, rating: 3 },
        { ...base.candidate, workerId: WORKER_ID, distanceKm: 1, rating: 5 },
        { ...base.candidate, workerId: WORKER_B, distanceKm: 4, rating: 4 },
      ],
    };
    const result = rankCandidates(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((candidate) => candidate.workerId)).toEqual([
      WORKER_ID,
      WORKER_B,
      WORKER_C,
    ]);
    expect(result.value[0]?.score).toBeGreaterThan(result.value[1]?.score ?? 0);
    expect(result.value[0]?.reasons.length).toBe(5);

    const again = rankCandidates(input);
    expect(again).toEqual(result);
  });

  it('breaks exact ties by worker id ascending', () => {
    const identical = [
      { ...base.candidate, workerId: WORKER_C },
      { ...base.candidate, workerId: WORKER_ID },
    ];
    const result = rankCandidates({ maxDistanceKm: 10, candidates: identical });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.map((candidate) => candidate.workerId)).toEqual([WORKER_ID, WORKER_C]);
    }
  });

  it('rejects invalid inputs instead of ranking them', () => {
    const badRating = rankCandidates({
      maxDistanceKm: 10,
      candidates: [{ ...base.candidate, rating: 9 }],
    });
    expect(badRating.ok).toBe(false);
    if (!badRating.ok) expect(badRating.error.code).toBe('INVALID_RANKING_INPUT');

    const badDistance = rankCandidates({ maxDistanceKm: 0, candidates: [base.candidate] });
    expect(badDistance.ok).toBe(false);

    const zeroWeights = rankCandidates({
      maxDistanceKm: 10,
      candidates: [base.candidate],
      weights: {
        proximity: 0,
        rating: 0,
        experience: 0,
        availability: 0,
        load: 0,
      },
    });
    expect(zeroWeights.ok).toBe(false);
    expect(DEFAULT_RANKING_WEIGHTS.proximity).toBeGreaterThan(0);
  });
});
