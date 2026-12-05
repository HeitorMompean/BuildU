import { customerPrincipal, systemPrincipal, workerPrincipal } from '@hs/domain/src/index.js';
import type { Kysely, Transaction } from 'kysely';
import { describe, expect, it } from 'vitest';

import type { DB } from '../../database/types.js';
import type {
  CandidateRecord,
  JobForMatching,
  OpportunityInsert,
  OpportunityLock,
  OpportunityRecord,
} from './matching.repository.js';
import type { MatchingRepository } from './matching.repository.js';
import { MatchingService } from './matching.service.js';
import { RankingService } from './ranking.service.js';

const JOB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';
const WORKER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_WORKER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SERVICE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OPPORTUNITY_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const NOW = new Date('2026-02-01T08:00:00.000Z');

function job(overrides: Partial<JobForMatching> = {}): JobForMatching {
  return {
    id: JOB_ID,
    customerId: CUSTOMER_ID,
    serviceId: SERVICE_ID,
    status: 'matching',
    description: 'Fix sink\n\nMy sink leaks badly under the cabinet.',
    scheduleStart: new Date('2026-02-02T09:00:00.000Z'),
    scheduleEnd: new Date('2026-02-02T11:00:00.000Z'),
    currency: 'GBP',
    budgetMinor: '15000',
    version: 1,
    latitude: 51.5074,
    longitude: -0.1278,
    ...overrides,
  };
}

function candidate(overrides: Partial<CandidateRecord> & { workerId: string }): CandidateRecord {
  return {
    workerUserId: WORKER_USER_ID,
    verificationStatus: 'verified',
    rating: '4.50',
    completedJobs: 4,
    maxConcurrentJobs: 2,
    latitude: 51.5074,
    longitude: -0.1278,
    radiusMeters: 20_000,
    distanceMeters: 1_500,
    activeOpportunities: 0,
    availability: [{ dayOfWeek: 1, startMinute: 540, endMinute: 660 }],
    ...overrides,
  };
}

function opportunity(overrides: Partial<OpportunityRecord> = {}): OpportunityRecord {
  return {
    id: OPPORTUNITY_ID,
    jobId: JOB_ID,
    workerId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    workerUserId: WORKER_USER_ID,
    status: 'pending',
    score: '82.50',
    distanceMeters: 1_500,
    rank: 1,
    expiresAt: new Date('2026-02-01T09:00:00.000Z'),
    createdAt: new Date('2026-02-01T08:00:00.000Z'),
    updatedAt: new Date('2026-02-01T08:00:00.000Z'),
    serviceId: SERVICE_ID,
    jobStatus: 'matching',
    description: 'Fix sink\n\nMy sink leaks badly under the cabinet.',
    scheduleStart: new Date('2026-02-02T09:00:00.000Z'),
    scheduleEnd: new Date('2026-02-02T11:00:00.000Z'),
    currency: 'GBP',
    budgetMinor: '15000',
    latitude: 51.5074,
    longitude: -0.1278,
    ...overrides,
  };
}

class FakeMatchingRepository {
  jobRecord: JobForMatching | null = job();
  candidates: readonly CandidateRecord[] = [
    candidate({ workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', distanceMeters: 1_000 }),
    candidate({
      workerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      workerUserId: OTHER_WORKER_USER_ID,
      distanceMeters: 9_000,
      availability: [{ dayOfWeek: 3, startMinute: 540, endMinute: 660 }],
    }),
  ];
  rows = new Map<string, OpportunityRecord>();
  events: Array<{ fromStatus: string | null; toStatus: string; reason: string | null }> = [];
  runs: Array<{ jobId: string; radiusMeters: number; candidateCount: number }> = [];
  upserts: OpportunityInsert[] = [];
  workerProfile: { workerId: string; verificationStatus: string } | null = {
    workerId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    verificationStatus: 'verified',
  };
  listedRows: readonly OpportunityRecord[] = [];
  lockJobStatus = 'matching';

  async findJob(id: string): Promise<JobForMatching | null> {
    return this.jobRecord && this.jobRecord.id === id ? this.jobRecord : null;
  }

  async findCandidates(): Promise<readonly CandidateRecord[]> {
    return this.candidates;
  }

  async createRun(
    _trx: Transaction<DB>,
    input: { jobId: string; radiusMeters: number; candidateCount: number },
  ): Promise<string> {
    this.runs.push(input);
    return 'run-id';
  }

  async upsertOpportunity(
    _trx: Transaction<DB>,
    input: OpportunityInsert,
  ): Promise<{ id: string; status: string } | null> {
    this.upserts.push(input);
    return { id: `opp-${input.workerId}`, status: 'pending' };
  }

  async lockById(_trx: Transaction<DB>, id: string): Promise<OpportunityLock | null> {
    const row = this.rows.get(id);
    if (!row) return null;
    return {
      id: row.id,
      jobId: row.jobId,
      workerId: row.workerId,
      workerUserId: row.workerUserId,
      status: row.status,
      expiresAt: row.expiresAt,
      updatedAt: row.updatedAt,
    };
  }

  async lockJob(): Promise<{ id: string; status: string; version: number; customerId: string } | null> {
    return { id: JOB_ID, status: this.lockJobStatus, version: 1, customerId: CUSTOMER_ID };
  }

  async setStatus(
    _trx: Transaction<DB>,
    id: string,
    fromStatus: string,
    toStatus: string,
  ): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.status !== fromStatus) return false;
    this.rows.set(id, { ...row, status: toStatus, updatedAt: new Date(NOW.getTime()) });
    return true;
  }

  async appendEvent(
    _trx: Transaction<DB>,
    entry: { fromStatus: string | null; toStatus: string; reason: string | null },
  ): Promise<void> {
    this.events.push(entry);
  }

  async listForWorker(): Promise<readonly OpportunityRecord[]> {
    return this.listedRows;
  }

  async expireDue(
    _trx: Transaction<DB>,
    at: string,
  ): Promise<readonly { id: string; jobId: string; workerId: string }[]> {
    const due = [...this.rows.values()].filter(
      (row) => row.status === 'pending' && row.expiresAt.getTime() <= Date.parse(at),
    );
    for (const row of due) {
      this.rows.set(row.id, { ...row, status: 'expired' });
    }
    return due.map((row) => ({ id: row.id, jobId: row.jobId, workerId: row.workerId }));
  }

  async findWorkerProfile(): Promise<{ workerId: string; verificationStatus: string } | null> {
    return this.workerProfile;
  }
}

function fakeDb(): Kysely<DB> {
  return {
    transaction: () => ({
      execute: async <T>(work: (trx: Transaction<DB>) => Promise<T>): Promise<T> =>
        work({} as Transaction<DB>),
    }),
  } as unknown as Kysely<DB>;
}

class FixedClockService extends MatchingService {
  constructor(
    repo: FakeMatchingRepository,
    ranking: RankingService,
    db: Kysely<DB>,
    private readonly fixed: Date,
  ) {
    super(repo as unknown as MatchingRepository, ranking, db);
  }

  protected override now(): Date {
    return this.fixed;
  }
}

function build(): { service: MatchingService; repo: FakeMatchingRepository } {
  const repo = new FakeMatchingRepository();
  const service = new FixedClockService(repo, new RankingService(), fakeDb(), NOW);
  return { service, repo };
}

const worker = workerPrincipal(WORKER_USER_ID as never);
const otherWorker = workerPrincipal(OTHER_WORKER_USER_ID as never);
const customer = customerPrincipal(CUSTOMER_ID as never);
const system = systemPrincipal('test');

describe('MatchingService.runForJob', () => {
  it('rejects a customer triggering a run', async () => {
    const { service } = build();
    await expect(service.runForJob(customer, JOB_ID)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('persists a run and one invitation per eligible worker, with explanations', async () => {
    const { service, repo } = build();
    const summary = await service.runForJob(system, JOB_ID);

    expect(summary.evaluatedCount).toBe(2);
    expect(summary.eligibleCount).toBe(1);
    expect(summary.invited).toHaveLength(1);
    expect(summary.invited[0]).toMatchObject({
      workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      rank: 1,
      distanceMeters: 1000,
    });
    expect(summary.invited[0]?.reasons.length).toBeGreaterThan(0);
    expect(summary.rejected).toEqual([
      {
        workerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        reasons: ['schedule_unavailable'],
      },
    ]);
    expect(repo.runs).toEqual([{ jobId: JOB_ID, radiusMeters: 25_000, candidateCount: 2 }]);
    expect(repo.upserts).toHaveLength(1);
    expect(repo.upserts[0]).toMatchObject({
      jobId: JOB_ID,
      workerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      score: '82.10',
      distanceMeters: 1000,
      rank: 1,
      expiresAt: '2026-02-01T09:00:00.000Z',
    });
  });

  it('refuses to match a job that is already booked', async () => {
    const { service, repo } = build();
    repo.jobRecord = job({ status: 'booked' });
    await expect(service.runForJob(system, JOB_ID)).rejects.toMatchObject({
      code: 'JOB_NOT_MATCHABLE',
    });
  });

  it('clamps the radius to the documented bounds', async () => {
    const { service, repo } = build();
    const summary = await service.runForJob(system, JOB_ID, { radiusMeters: 900_000 });
    expect(summary.radiusMeters).toBe(50_000);
    expect(repo.runs[0]?.radiusMeters).toBe(50_000);
  });
});

describe('MatchingService.listOpportunities', () => {
  it('rejects a customer and an account without a worker profile', async () => {
    const { service, repo } = build();
    await expect(service.listOpportunities(customer, {})).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    repo.workerProfile = null;
    await expect(service.listOpportunities(worker, {})).rejects.toMatchObject({
      code: 'WORKER_PROFILE_REQUIRED',
    });
  });

  it('exposes only a rounded area, never the exact location', async () => {
    const { service, repo } = build();
    repo.listedRows = [opportunity()];
    const page = await service.listOpportunities(worker, {});

    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.job.approximateArea).toEqual({ latitude: 51.51, longitude: -0.13 });
    expect(page.items[0]?.status).toBe('open');
    expect(page.items[0]?.job).not.toHaveProperty('addressLine1');
    expect(page.items[0]?.job).not.toHaveProperty('postcode');
    expect(page.items[0]?.rankScore).toBe('82.50');
  });

  it('rejects a malformed cursor', async () => {
    const { service } = build();
    await expect(service.listOpportunities(worker, { cursor: 'not-a-cursor' })).rejects.toMatchObject(
      { code: 'INVALID_CURSOR' },
    );
  });
});

describe('MatchingService opportunity decisions', () => {
  function withOpportunity(overrides: Partial<OpportunityRecord> = {}): {
    service: MatchingService;
    repo: FakeMatchingRepository;
  } {
    const built = build();
    const row = opportunity(overrides);
    built.repo.rows.set(row.id, row);
    return built;
  }

  it('accepts once and is idempotent on repeat', async () => {
    const { service, repo } = withOpportunity();
    const first = await service.acceptOpportunity(worker, OPPORTUNITY_ID, { version: 1 });
    expect(first).toEqual({
      opportunityId: OPPORTUNITY_ID,
      status: 'accepted',
      acceptedAt: NOW.toISOString(),
      quoteDeadlineAt: '2026-02-01T09:00:00.000Z',
    });
    expect(repo.events).toEqual([
      expect.objectContaining({ fromStatus: 'pending', toStatus: 'accepted', reason: null }),
    ]);

    const repeat = await service.acceptOpportunity(worker, OPPORTUNITY_ID, { version: 1 });
    expect(repeat.status).toBe('accepted');
    expect(repo.events).toHaveLength(1);
  });

  it('rejects another worker, an expired window, and a stale version', async () => {
    const { service } = withOpportunity();
    await expect(
      service.acceptOpportunity(otherWorker, OPPORTUNITY_ID, { version: 1 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await expect(
      service.acceptOpportunity(worker, OPPORTUNITY_ID, { version: 2 }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });

    const expired = withOpportunity({ expiresAt: new Date('2026-01-31T00:00:00.000Z') });
    await expect(
      expired.service.acceptOpportunity(worker, OPPORTUNITY_ID, { version: 1 }),
    ).rejects.toMatchObject({ code: 'OPPORTUNITY_EXPIRED' });
  });

  it('rejects an accept after the job stopped matching', async () => {
    const { service, repo } = withOpportunity();
    repo.lockJobStatus = 'cancelled';
    await expect(
      service.acceptOpportunity(worker, OPPORTUNITY_ID, { version: 1 }),
    ).rejects.toMatchObject({ code: 'OPPORTUNITY_JOB_NOT_MATCHING' });
  });

  it('declines idempotently and refuses to change a decided opportunity', async () => {
    const { service, repo } = withOpportunity();
    const first = await service.declineOpportunity(worker, OPPORTUNITY_ID, {
      version: 1,
      reason: 'too far',
    });
    expect(first).toEqual({ opportunityId: OPPORTUNITY_ID, status: 'declined' });
    expect(repo.events).toEqual([
      expect.objectContaining({ fromStatus: 'pending', toStatus: 'declined', reason: 'too far' }),
    ]);

    const repeat = await service.declineOpportunity(worker, OPPORTUNITY_ID, { version: 1 });
    expect(repeat.status).toBe('declined');
    expect(repo.events).toHaveLength(1);

    await expect(
      service.acceptOpportunity(worker, OPPORTUNITY_ID, { version: 1 }),
    ).rejects.toMatchObject({ code: 'OPPORTUNITY_NOT_PENDING' });
  });

  it('expires due opportunities only for the system actor', async () => {
    const { service, repo } = withOpportunity();
    await expect(service.expireDueOpportunities(worker)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    const expired = await service.expireDueOpportunities(system, '2026-02-01T10:00:00.000Z');
    expect(expired).toBe(1);
    expect(repo.rows.get(OPPORTUNITY_ID)?.status).toBe('expired');
    expect(repo.events).toEqual([
      expect.objectContaining({
        fromStatus: 'pending',
        toStatus: 'expired',
        reason: 'opportunity window elapsed',
      }),
    ]);
  });
});
