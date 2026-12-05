import { describe, expect, it } from 'vitest';

import { AuditService } from '../../src/modules/audit/audit.service.js';
import type {
  BookingListFilter,
  BookingLock,
  BookingRecord,
  BookingsRepository,
} from '../../src/modules/bookings/bookings.repository.js';
import { BookingsService } from '../../src/modules/bookings/bookings.service.js';
import {
  IDS,
  admin,
  customer,
  expectRejected,
  fakeDatabase,
  worker,
} from './harness.js';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const SCHEDULED_START = new Date('2026-06-02T09:00:00.000Z');

class FakeBookingsRepository {
  readonly bookings = new Map<string, BookingRecord>();
  readonly historyRows: { fromStatus: string; toStatus: string }[] = [];

  constructor(status = 'scheduled') {
    this.bookings.set(IDS.bookingA, {
      id: IDS.bookingA,
      jobId: IDS.jobA,
      quoteId: IDS.quoteA,
      customerId: IDS.customerA,
      workerId: IDS.workerProfileA,
      workerUserId: IDS.workerAUser,
      status,
      currency: 'GBP',
      amountMinor: '5000',
      scheduledStart: SCHEDULED_START,
      scheduledEnd: new Date('2026-06-02T11:00:00.000Z'),
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
    });
  }

  async findById(id: string): Promise<BookingRecord | null> {
    return this.bookings.get(id) ?? null;
  }

  async listForParticipant(userId: string, _filter: BookingListFilter): Promise<readonly BookingRecord[]> {
    return [...this.bookings.values()].filter(
      (booking) => booking.customerId === userId || booking.workerUserId === userId,
    );
  }

  async lockById(_trx: unknown, id: string): Promise<BookingLock | null> {
    const record = this.bookings.get(id);
    if (!record) return null;
    return {
      id: record.id,
      jobId: record.jobId,
      customerId: record.customerId,
      workerId: record.workerId,
      workerUserId: record.workerUserId,
      status: record.status,
      version: record.version,
      scheduledStart: record.scheduledStart,
      scheduledEnd: record.scheduledEnd,
      currency: record.currency,
      amountMinor: record.amountMinor,
    };
  }

  async setStatus(
    _trx: unknown,
    id: string,
    version: number,
    from: string,
    to: string,
  ): Promise<boolean> {
    const record = this.bookings.get(id);
    if (!record || record.status !== from || record.version !== version) return false;
    this.bookings.set(id, {
      ...record,
      status: to,
      version: record.version + 1,
      updatedAt: NOW,
      startedAt: to === 'in_progress' ? NOW : record.startedAt,
      completedAt: to === 'completed' ? NOW : record.completedAt,
      cancelledAt: to === 'cancelled' ? NOW : record.cancelledAt,
    });
    return true;
  }

  async appendHistory(_trx: unknown, entry: { fromStatus: string; toStatus: string }): Promise<void> {
    this.historyRows.push({ fromStatus: entry.fromStatus, toStatus: entry.toStatus });
  }

  async history(): Promise<readonly { fromStatus: string | null; toStatus: string; reason: string | null; createdAt: Date }[]> {
    return this.historyRows.map((entry) => ({
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      reason: null,
      createdAt: NOW,
    }));
  }
}

function harness(status = 'scheduled', clock: Date = NOW) {
  const repo = new FakeBookingsRepository(status);
  const service = new BookingsService(
    repo as unknown as BookingsRepository,
    new AuditService(),
    fakeDatabase().db,
  );
  Object.defineProperty(service, 'now', { value: () => clock });
  return { repo, service };
}

describe('bookings/idor — participants only', () => {
  it('refuses another customer or worker reading the booking', async () => {
    const { service } = harness();
    for (const actor of [customer(IDS.customerB), worker(IDS.workerBUser)]) {
      await expectRejected(service.getBooking(actor, IDS.bookingA), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
      await expectRejected(service.history(actor, IDS.bookingA), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });

  it('refuses another worker starting or cancelling the booking', async () => {
    const { service } = harness();
    await expectRejected(service.startBooking(worker(IDS.workerBUser), IDS.bookingA, { version: 1 }), {
      codes: ['FORBIDDEN_ACTOR'],
      statuses: [403],
    });
    await expectRejected(
      service.cancelBooking(worker(IDS.workerBUser), IDS.bookingA, { version: 1, reason: 'nope' }),
      { codes: ['FORBIDDEN_ACTOR'], statuses: [403] },
    );
  });

  it('refuses another worker completing, and reports the state error first', async () => {
    const { service } = harness('in_progress', new Date('2026-06-03T12:00:00.000Z'));
    await expectRejected(service.completeBooking(worker(IDS.workerBUser), IDS.bookingA, { version: 1 }), {
      codes: ['FORBIDDEN_ACTOR'],
      statuses: [403],
    });
  });

  it('rejects completing a scheduled booking before it is in progress', async () => {
    const { service } = harness();
    await expectRejected(service.completeBooking(worker(IDS.workerAUser), IDS.bookingA, { version: 1 }), {
      codes: ['INVALID_TRANSITION'],
      statuses: [409],
    });
  });

  it('lets each participant see only their own bookings', async () => {
    const { service } = harness();
    const asCustomer = await service.listBookings(customer(IDS.customerA), {});
    expect(asCustomer.items.map((booking) => booking.id)).toEqual([IDS.bookingA]);
    const asWorker = await service.listBookings(worker(IDS.workerAUser), {});
    expect(asWorker.items).toHaveLength(1);
    const asOther = await service.listBookings(customer(IDS.customerB), {});
    expect(asOther.items).toEqual([]);
  });
});

describe('bookings/transitions — state machine and ownership', () => {
  it('refuses starting a pending_payment booking (payment not confirmed)', async () => {
    const { service } = harness('pending_payment');
    await expectRejected(service.startBooking(worker(IDS.workerAUser), IDS.bookingA, { version: 1 }), {
      codes: ['INVALID_TRANSITION'],
      statuses: [409],
    });
  });

  it('refuses a customer starting or completing the work', async () => {
    const { service } = harness();
    await expectRejected(service.startBooking(customer(IDS.customerA), IDS.bookingA, { version: 1 }), {
      codes: ['FORBIDDEN_ACTOR'],
      statuses: [403],
    });
    await expectRejected(
      service.completeBooking(customer(IDS.customerA), IDS.bookingA, { version: 1 }),
      { codes: ['INVALID_TRANSITION'], statuses: [409] },
    );
  });

  it('refuses completing before the scheduled start', async () => {
    const { service } = harness('in_progress');
    await expectRejected(
      service.completeBooking(worker(IDS.workerAUser), IDS.bookingA, { version: 1 }),
      { codes: ['INVALID_SCHEDULE'], statuses: [400] },
    );
  });

  it('refuses a worker cancelling under the current policy', async () => {
    const { service } = harness();
    await expectRejected(
      service.cancelBooking(worker(IDS.workerAUser), IDS.bookingA, {
        version: 1,
        reason: 'changed my mind',
      }),
      { codes: ['FORBIDDEN_ACTOR'], statuses: [403] },
    );
  });

  it('lets the owning customer cancel and refuses a second cancel or a completed transition', async () => {
    const { service } = harness();
    const cancelled = await service.cancelBooking(customer(IDS.customerA), IDS.bookingA, {
      version: 1,
      reason: 'plans changed',
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelledAt).not.toBeNull();

    await expectRejected(
      service.cancelBooking(customer(IDS.customerA), IDS.bookingA, {
        version: cancelled.version,
        reason: 'again',
      }),
      { codes: ['TERMINAL_STATE'], statuses: [409] },
    );
  });

  it('rejects a stale version instead of applying it twice', async () => {
    const { repo, service } = harness('scheduled', new Date('2026-06-02T09:30:00.000Z'));
    await service.startBooking(worker(IDS.workerAUser), IDS.bookingA, { version: 1 });
    expect(repo.bookings.get(IDS.bookingA)?.status).toBe('in_progress');

    await expectRejected(service.startBooking(worker(IDS.workerAUser), IDS.bookingA, { version: 1 }), {
      codes: ['STALE_VERSION'],
      statuses: [409],
    });
  });

  it('keeps an operator without permission out of participant reads', async () => {
    const { service } = harness();
    await expectRejected(service.getBooking(admin(), IDS.bookingA), { statuses: [403] });
    await expectRejected(service.history(admin(), IDS.bookingA), { statuses: [403] });
  });

  it('SPEC GAP F-3: an operator with jobs:manage can start a participant booking', async () => {
    // Finding F-3 in docs/security/verification-round-06.md: the route declares
    // `participant`, but the domain grants `jobs:manage` an override. This
    // characterises current behaviour so the finding cannot regress silently;
    // replace it with a 403 assertion when the contract is reconciled.
    const { service } = harness();
    const started = await service.startBooking(admin('jobs:manage'), IDS.bookingA, { version: 1 });
    expect(started.status).toBe('in_progress');
  });
});
