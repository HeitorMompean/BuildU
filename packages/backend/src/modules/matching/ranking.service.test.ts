import { describe, expect, it } from 'vitest';

import type { CandidateRecord, JobForMatching } from './matching.repository.js';
import { expandAvailability, overlapMinutes, RankingService } from './ranking.service.js';

const JOB: JobForMatching = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  customerId: '99999999-9999-4999-8999-999999999999',
  serviceId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  status: 'matching',
  description: 'Fix sink\n\nMy sink leaks badly under the cabinet.',
  // Monday 09:00–11:00 UTC.
  scheduleStart: new Date('2026-02-02T09:00:00.000Z'),
  scheduleEnd: new Date('2026-02-02T11:00:00.000Z'),
  currency: 'GBP',
  budgetMinor: '15000',
  version: 1,
  latitude: 51.5074,
  longitude: -0.1278,
};

const MONDAY_WINDOW = [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 11 * 60 }];

function candidate(overrides: Partial<CandidateRecord> & { workerId: string }): CandidateRecord {
  return {
    workerUserId: `user-${overrides.workerId}`,
    verificationStatus: 'verified',
    rating: '4.50',
    completedJobs: 10,
    maxConcurrentJobs: 3,
    latitude: 51.5074,
    longitude: -0.1278,
    radiusMeters: 20_000,
    distanceMeters: 1_000,
    activeOpportunities: 0,
    availability: MONDAY_WINDOW,
    ...overrides,
  };
}

describe('expandAvailability', () => {
  it('maps UTC weekday/minute windows onto the schedule days', () => {
    const windows = expandAvailability(
      MONDAY_WINDOW,
      JOB.scheduleStart!.getTime(),
      JOB.scheduleEnd!.getTime(),
    );
    const monday = windows.filter((window) => window.start.startsWith('2026-02-02'));
    expect(monday).toEqual([
      { start: '2026-02-02T09:00:00.000Z', end: '2026-02-02T11:00:00.000Z' },
    ]);
  });

  it('handles windows ending at midnight', () => {
    const windows = expandAvailability(
      [{ dayOfWeek: 1, startMinute: 23 * 60, endMinute: 1440 }],
      JOB.scheduleStart!.getTime(),
      JOB.scheduleEnd!.getTime(),
    );
    expect(windows.map((window) => [window.start, window.end])).toContainEqual([
      '2026-02-02T23:00:00.000Z',
      '2026-02-03T00:00:00.000Z',
    ]);
  });
});

describe('overlapMinutes', () => {
  it('merges overlapping windows instead of double counting', () => {
    const windows = [
      { start: '2026-02-02T09:00:00.000Z', end: '2026-02-02T10:30:00.000Z' },
      { start: '2026-02-02T10:00:00.000Z', end: '2026-02-02T11:00:00.000Z' },
    ] as never;
    expect(
      overlapMinutes(
        windows,
        new Date('2026-02-02T09:00:00.000Z').getTime(),
        new Date('2026-02-02T11:00:00.000Z').getTime(),
      ),
    ).toBe(120);
  });

  it('reports a partial overlap', () => {
    const windows = [
      { start: '2026-02-02T10:00:00.000Z', end: '2026-02-02T12:00:00.000Z' },
    ] as never;
    expect(
      overlapMinutes(
        windows,
        new Date('2026-02-02T09:00:00.000Z').getTime(),
        new Date('2026-02-02T11:00:00.000Z').getTime(),
      ),
    ).toBe(60);
  });
});

describe('RankingService', () => {
  const ranking = new RankingService();

  it('ranks the nearer worker first and explains every factor', () => {
    const outcome = ranking.evaluate(
      [
        candidate({ workerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', distanceMeters: 8_000 }),
        candidate({ workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', distanceMeters: 1_000 }),
      ],
      JOB,
      20_000,
    );

    expect(outcome.ranked.map((entry) => entry.candidate.workerId)).toEqual([
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ]);
    expect(outcome.ranked.map((entry) => entry.rank)).toEqual([1, 2]);
    expect(outcome.ranked[0]?.reasons).toEqual(
      expect.arrayContaining([
        'proximity=0.95',
        'rating=0.90',
        'experience=0.20',
        'availability=1.00',
        'load=1.00',
      ]),
    );
  });

  it('is deterministic for equal scores regardless of input order', () => {
    const workers = [
      candidate({ workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
      candidate({ workerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }),
      candidate({ workerId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }),
    ];
    const forward = ranking.evaluate(workers, JOB, 20_000);
    const reverse = ranking.evaluate([...workers].reverse(), JOB, 20_000);
    expect(reverse.ranked.map((entry) => entry.candidate.workerId)).toEqual(
      forward.ranked.map((entry) => entry.candidate.workerId),
    );
    expect(forward.ranked.map((entry) => entry.candidate.workerId)).toEqual([
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    ]);
  });

  it('rejects a worker whose availability does not cover the schedule', () => {
    const outcome = ranking.evaluate(
      [
        candidate({
          workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          availability: [{ dayOfWeek: 3, startMinute: 540, endMinute: 660 }],
        }),
      ],
      JOB,
      20_000,
    );
    expect(outcome.ranked).toHaveLength(0);
    expect(outcome.rejected).toEqual([
      {
        workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        reasons: ['schedule_unavailable'],
      },
    ]);
  });

  it('rejects a worker at opportunity capacity', () => {
    const outcome = ranking.evaluate(
      [candidate({ workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', activeOpportunities: 3 })],
      JOB,
      20_000,
    );
    expect(outcome.rejected[0]?.reasons).toContain('at_capacity');
  });

  it('rejects workers outside their service area or the run radius', () => {
    const outcome = ranking.evaluate(
      [
        candidate({
          workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          radiusMeters: 500,
          distanceMeters: 5_000,
        }),
      ],
      JOB,
      20_000,
    );
    expect(outcome.rejected[0]?.reasons).toEqual(
      expect.arrayContaining(['outside_service_area']),
    );
  });

  it('rejects an unverified worker with an explainable reason', () => {
    const outcome = ranking.evaluate(
      [
        candidate({
          workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          verificationStatus: 'pending',
        }),
      ],
      JOB,
      20_000,
    );
    expect(outcome.rejected[0]?.reasons).toContain('verification_pending');
  });

  it('rejects every candidate when the job has no schedule', () => {
    const outcome = ranking.evaluate(
      [candidate({ workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })],
      { ...JOB, scheduleStart: null, scheduleEnd: null },
      20_000,
    );
    expect(outcome.ranked).toHaveLength(0);
    expect(outcome.rejected[0]?.reasons).toContain('schedule_unavailable');
  });
});
