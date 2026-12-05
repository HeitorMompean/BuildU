import {
  customerPrincipal,
  systemPrincipal,
  workerPrincipal,
} from '@hs/domain/src/index.js';
import type { Kysely, Transaction } from 'kysely';
import { describe, expect, it } from 'vitest';

import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import type { BookingLock, BookingRecord } from './bookings.repository.js';
import type { BookingsRepository } from './bookings.repository.js';
import { BookingsService } from './bookings.service.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const JOB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const QUOTE_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';
const OTHER_CUSTOMER_ID = '88888888-8888-4888-8888-888888888888';
const WORKER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_WORKER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const WORKER_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const NOW = new Date('2026-02-02T09:30:00.000Z');

function booking(overrides: Partial<BookingRecord> = {}): BookingRecord {
  return {
    id: BOOKING_ID,
    jobId: JOB_ID,
    quoteId: QUOTE_ID,
    customerId: CUSTOMER_ID,
    workerId: WORKER_ID,
    workerUserId: WORKER_USER_ID,
    status: 'scheduled',
    currency: 'GBP',
    amountMinor: '195000',
    scheduledStart: new Date('2026-02-02T09:00:00.000Z'),
    scheduledEnd: new Date('2026-02-02T11:00:00.000Z'),
    version: 2,
    createdAt: new Date('2026-02-01T08:00:00.000Z'),
    updatedAt: new Date('2026-02-01T08:00:00.000Z'),
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    ...overrides,
  };
}

class FakeBookingsRepository {
  record: BookingRecord | null = booking();
  historyRows: Array<{ fromStatus: string; toStatus: string; reason: string | null }> = [];

  async findById(): Promise<BookingRecord | null> {
    return this.record;
  }

  async lockById(): Promise<BookingLock | null> {
    if (!this.record) return null;
    return {
      id: this.record.id,
      jobId: this.record.jobId,
      customerId: this.record.customerId,
      workerId: this.record.workerId,
      workerUserId: this.record.workerUserId,
      status: this.record.status,
      version: this.record.version,
      scheduledStart: this.record.scheduledStart,
      scheduledEnd: this.record.scheduledEnd,
      currency: this.record.currency,
      amountMinor: this.record.amountMinor,
    };
  }

  async setStatus(
    _trx: Transaction<DB>,
    _id: string,
    expectedVersion: number,
    fromStatus: string,
    toStatus: string,
  ): Promise<boolean> {
    if (!this.record || this.record.version !== expectedVersion) return false;
    if (this.record.status !== fromStatus) return false;
    this.record = { ...this.record, status: toStatus, version: this.record.version + 1 };
    return true;
  }

  async appendHistory(
    _trx: Transaction<DB>,
    entry: { fromStatus: string | null; toStatus: string; reason: string | null },
  ): Promise<void> {
    this.historyRows.push({
      fromStatus: entry.fromStatus ?? '',
      toStatus: entry.toStatus,
      reason: entry.reason,
    });
  }

  async history(): Promise<
    readonly { fromStatus: string | null; toStatus: string; reason: string | null; createdAt: Date }[]
  > {
    return this.historyRows.map((entry) => ({ ...entry, createdAt: NOW }));
  }

  async listForParticipant(): Promise<readonly BookingRecord[]> {
    return this.record ? [this.record] : [];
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

class FixedClockBookingsService extends BookingsService {
  constructor(
    repo: FakeBookingsRepository,
    audit: AuditService,
    db: Kysely<DB>,
    private readonly fixed: Date,
  ) {
    super(repo as unknown as BookingsRepository, audit, db);
  }

  protected override now(): Date {
    return this.fixed;
  }
}

function build(): { service: BookingsService; repo: FakeBookingsRepository } {
  const repo = new FakeBookingsRepository();
  const service = new FixedClockBookingsService(repo, new AuditService(), fakeDb(), NOW);
  return { service, repo };
}

const worker = workerPrincipal(WORKER_USER_ID as never);
const otherWorker = workerPrincipal(OTHER_WORKER_USER_ID as never);
const customer = customerPrincipal(CUSTOMER_ID as never);
const otherCustomer = customerPrincipal(OTHER_CUSTOMER_ID as never);
const system = systemPrincipal('payment-confirmation');

describe('BookingsService payment seam', () => {
  it('refuses to start a pending_payment booking and to schedule it as a customer', async () => {
    const { service, repo } = build();
    repo.record = booking({ status: 'pending_payment', version: 1 });

    await expect(
      service.startBooking(worker, BOOKING_ID, { version: 1 }),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });

    await expect(
      service.scheduleAfterPayment(customer, BOOKING_ID, 1),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('schedules only through trusted system confirmation and records history', async () => {
    const { service, repo } = build();
    repo.record = booking({ status: 'pending_payment', version: 1 });

    const scheduled = await service.scheduleAfterPayment(system, BOOKING_ID, 1);
    expect(scheduled.status).toBe('scheduled');
    expect(repo.historyRows).toEqual([
      {
        fromStatus: 'pending_payment',
        toStatus: 'scheduled',
        reason: 'payment confirmed by trusted server-side confirmation',
      },
    ]);
  });
});

describe('BookingsService lifecycle', () => {
  it('lets only the assigned worker start and complete', async () => {
    const { service, repo } = build();
    await expect(
      service.startBooking(otherWorker, BOOKING_ID, { version: 2 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR' });

    const started = await service.startBooking(worker, BOOKING_ID, { version: 2 });
    expect(started.status).toBe('in_progress');
    expect(repo.historyRows.at(-1)).toEqual({
      fromStatus: 'scheduled',
      toStatus: 'in_progress',
      reason: null,
    });

    const completed = await service.completeBooking(worker, BOOKING_ID, {
      version: 3,
      note: 'done',
    });
    expect(completed.status).toBe('completed');
    expect(repo.historyRows.at(-1)).toEqual({
      fromStatus: 'in_progress',
      toStatus: 'completed',
      reason: 'done',
    });
  });

  it('refuses completion before the scheduled start', async () => {
    const repo = new FakeBookingsRepository();
    repo.record = booking({ status: 'in_progress', version: 3 });
    const early = new FixedClockBookingsService(
      repo,
      new AuditService(),
      fakeDb(),
      new Date('2026-02-02T08:00:00.000Z'),
    );
    await expect(
      early.completeBooking(worker, BOOKING_ID, { version: 3 }),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEDULE' });
  });

  it('lets the customer cancel and refuses a worker cancellation', async () => {
    const { service, repo } = build();
    await expect(
      service.cancelBooking(worker, BOOKING_ID, { version: 2, reason: 'not coming' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR' });

    const cancelled = await service.cancelBooking(customer, BOOKING_ID, {
      version: 2,
      reason: 'changed plans',
    });
    expect(cancelled.status).toBe('cancelled');
    expect(repo.historyRows.at(-1)).toEqual({
      fromStatus: 'scheduled',
      toStatus: 'cancelled',
      reason: 'changed plans',
    });
  });

  it('rejects stale versions and invalid transitions', async () => {
    const { service } = build();
    await expect(
      service.startBooking(worker, BOOKING_ID, { version: 9 }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });

    await service.cancelBooking(customer, BOOKING_ID, { version: 2, reason: 'x' });
    await expect(
      service.startBooking(worker, BOOKING_ID, { version: 3 }),
    ).rejects.toMatchObject({ code: 'TERMINAL_STATE' });
  });

  it('hides bookings from non-participants', async () => {
    const { service } = build();
    await expect(service.getBooking(otherCustomer, BOOKING_ID)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(service.history(otherCustomer, BOOKING_ID)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('reports dispute eligibility only for a recent completion', async () => {
    const { service, repo } = build();
    repo.record = booking({
      status: 'completed',
      version: 4,
      completedAt: new Date('2026-02-01T09:30:00.000Z'),
    });
    const eligible = await service.getBooking(customer, BOOKING_ID);
    expect(eligible.disputeEligible).toBe(true);
    expect(eligible.completedAt).toBe('2026-02-01T09:30:00.000Z');

    repo.record = booking({
      status: 'completed',
      version: 4,
      completedAt: new Date('2025-11-01T09:30:00.000Z'),
    });
    const stale = await service.getBooking(customer, BOOKING_ID);
    expect(stale.disputeEligible).toBe(false);
  });
});
