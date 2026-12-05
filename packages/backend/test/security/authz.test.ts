import { describe, expect, it } from 'vitest';

import { AuditService } from '../../src/modules/audit/audit.service.js';
import { BookingsService } from '../../src/modules/bookings/bookings.service.js';
import type { BookingsRepository } from '../../src/modules/bookings/bookings.repository.js';
import { MatchingService } from '../../src/modules/matching/matching.service.js';
import type { MatchingRepository } from '../../src/modules/matching/matching.repository.js';
import { RankingService } from '../../src/modules/matching/ranking.service.js';
import { QuotesService } from '../../src/modules/quotes/quotes.service.js';
import type { QuotesRepository } from '../../src/modules/quotes/quotes.repository.js';
import type { CreateQuoteDto } from '../../src/modules/quotes/dto/quotes.dto.js';
import {
  IDS,
  admin,
  customer,
  expectRejected,
  fakeDatabase,
  forbiddenRepository,
  partialRepository,
  system,
  worker,
} from './harness.js';

function matching() {
  const db = fakeDatabase();
  return new MatchingService(
    forbiddenRepository<MatchingRepository>('matchingRepository'),
    new RankingService(),
    db.db,
  );
}

function quotes(repo: Partial<Record<keyof QuotesRepository, unknown>> = {}) {
  const db = fakeDatabase();
  return new QuotesService(
    partialRepository<QuotesRepository>(repo, 'quotesRepository'),
    new AuditService(),
    db.db,
  );
}

function bookings(repo: Partial<Record<keyof BookingsRepository, unknown>> = {}) {
  const db = fakeDatabase();
  return new BookingsService(
    partialRepository<BookingsRepository>(repo, 'bookingsRepository'),
    new AuditService(),
    db.db,
  );
}

const QUOTE_BODY: CreateQuoteDto = {
  lineItems: [{ description: 'Labour', quantity: 2, unitAmountMinor: '2500' }],
  validUntil: '2026-02-01T08:00:00.000Z',
};

const VERIFIED_WORKER = {
  findWorkerProfile: async () => ({ workerId: IDS.workerProfileA, verificationStatus: 'verified' }),
};

describe('auth/role-confusion — operator and customer tokens on the worker pool', () => {
  it('refuses an operator, customer or system principal listing opportunities', async () => {
    const service = matching();
    for (const actor of [admin('jobs:manage', 'workers:manage'), customer(IDS.customerA), system()]) {
      await expectRejected(service.listOpportunities(actor, {}), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });

  it('refuses accepting or declining as anything but the worker', async () => {
    const service = matching();
    for (const actor of [admin('jobs:manage'), customer(IDS.customerA), system()]) {
      await expectRejected(service.acceptOpportunity(actor, IDS.opportunityA, { version: 1 }), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
      await expectRejected(service.declineOpportunity(actor, IDS.opportunityA, { version: 1 }), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });

  it('keeps the expiry sweep and matching run to trusted orchestration', async () => {
    const service = matching();
    await expectRejected(service.expireDueOpportunities(admin('jobs:manage')), {
      codes: ['FORBIDDEN'],
      statuses: [403],
    });
    await expectRejected(service.expireDueOpportunities(worker(IDS.workerAUser)), {
      codes: ['FORBIDDEN'],
      statuses: [403],
    });
    for (const actor of [customer(IDS.customerA), worker(IDS.workerAUser), admin('jobs:read')]) {
      await expectRejected(service.runForJob(actor, IDS.jobA), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });
});

describe('auth/admin-route — participant tokens on operator surfaces', () => {
  it('refuses quote administration without jobs:read', async () => {
    const service = quotes();
    for (const actor of [
      customer(IDS.customerA),
      worker(IDS.workerAUser),
      admin('media:read', 'users:read'),
      admin(),
    ]) {
      await expectRejected(service.adminListQuotes(actor, {}), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
      await expectRejected(service.adminGetQuote(actor, IDS.quoteA), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });

  it('lets the permission, not the role, decide: jobs:read reaches the repository', async () => {
    const service = quotes();
    await expect(service.adminListQuotes(admin('jobs:read'), {})).rejects.toThrow(
      /quotesRepository\.listForAdmin was reached/,
    );
  });

  it('refuses worker-only quote listing for a customer or operator', async () => {
    const service = quotes();
    for (const actor of [customer(IDS.customerA), admin('jobs:manage'), system()]) {
      await expectRejected(service.listMyQuotes(actor, {}), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });

  it('refuses the participant booking list to an operator', async () => {
    const service = bookings();
    for (const actor of [admin('jobs:read', 'jobs:manage'), system()]) {
      await expectRejected(service.listBookings(actor, {}), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });
});

describe('workers/ineligible — unverified and suspended workers', () => {
  it('refuses a pending or suspended worker profile at quote time', async () => {
    for (const verificationStatus of ['pending', 'unsubmitted', 'rejected', 'suspended']) {
      const service = quotes({
        findWorkerProfile: async () => ({
          workerId: IDS.workerProfileUnverified,
          verificationStatus,
        }),
      });
      await expectRejected(service.saveDraft(worker(IDS.workerAUser), IDS.jobA, QUOTE_BODY), {
        codes: ['WORKER_NOT_VERIFIED'],
        statuses: [403],
      });
    }
  });

  it('refuses a worker with no profile at all', async () => {
    const service = quotes({ findWorkerProfile: async () => null });
    await expectRejected(service.listMyQuotes(worker(IDS.workerAUser), {}), {
      codes: ['WORKER_PROFILE_REQUIRED'],
      statuses: [403],
    });
  });
});

describe('quotes/idor — quoting a job without the right opportunity', () => {
  it('refuses a quote when the job is not accepting quotes', async () => {
    for (const status of ['booked', 'cancelled', 'draft', 'closed', 'expired']) {
      const service = quotes({
        ...VERIFIED_WORKER,
        findJob: async () => ({
          id: IDS.jobA,
          customerId: IDS.customerA,
          serviceId: IDS.serviceA,
          status,
          currency: 'GBP',
          version: 1,
          scheduleStart: new Date('2026-02-02T09:00:00.000Z'),
          scheduleEnd: new Date('2026-02-02T11:00:00.000Z'),
          latitude: 51.5,
          longitude: -0.12,
        }),
      });
      await expectRejected(service.saveDraft(worker(IDS.workerAUser), IDS.jobA, QUOTE_BODY), {
        codes: ['JOB_NOT_ACCEPTING_QUOTES'],
        statuses: [409],
      });
    }
  });

  it('refuses a quote without an accepted opportunity', async () => {
    const service = quotes({
      ...VERIFIED_WORKER,
      findJob: async () => ({
        id: IDS.jobA,
        customerId: IDS.customerA,
        serviceId: IDS.serviceA,
        status: 'matching',
        currency: 'GBP',
        version: 1,
        scheduleStart: new Date('2026-02-02T09:00:00.000Z'),
        scheduleEnd: new Date('2026-02-02T11:00:00.000Z'),
        latitude: 51.5,
        longitude: -0.12,
      }),
      findAcceptedOpportunity: async () => null,
    });
    await expectRejected(service.saveDraft(worker(IDS.workerAUser), IDS.jobA, QUOTE_BODY), {
      codes: ['OPPORTUNITY_NOT_ACCEPTED'],
      statuses: [403],
    });
  });

  it('refuses a customer or operator submitting on the worker route', async () => {
    const service = quotes();
    for (const actor of [customer(IDS.customerA), admin('jobs:manage'), system()]) {
      await expectRejected(service.saveDraft(actor, IDS.jobA, QUOTE_BODY), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });
});

describe('bookings/payment-seam — only trusted confirmation may schedule', () => {
  it('refuses every authenticated actor except system', async () => {
    const service = bookings();
    for (const actor of [
      customer(IDS.customerA),
      worker(IDS.workerAUser),
      admin('jobs:manage', 'jobs:read'),
    ]) {
      await expectRejected(service.scheduleAfterPayment(actor, IDS.bookingA, 1), {
        codes: ['FORBIDDEN'],
        statuses: [403],
      });
    }
  });

  it('never treats a browser-visible actor kind as payment confirmation', async () => {
    const service = bookings({
      lockById: async () => ({
        id: IDS.bookingA,
        jobId: IDS.jobA,
        customerId: IDS.customerA,
        workerId: IDS.workerProfileA,
        workerUserId: IDS.workerAUser,
        status: 'pending_payment',
        version: 1,
        scheduledStart: new Date('2026-02-02T09:00:00.000Z'),
        scheduledEnd: new Date('2026-02-02T11:00:00.000Z'),
        amountMinor: '5000',
        currency: 'GBP',
      }),
    });
    await expectRejected(service.scheduleAfterPayment(customer(IDS.customerA), IDS.bookingA, 1), {
      codes: ['FORBIDDEN'],
      statuses: [403],
    });
    // System still fails on the version it did not read: no silent write.
    await expectRejected(service.scheduleAfterPayment(system(), IDS.bookingA, 99), {
      codes: ['STALE_VERSION'],
      statuses: [409],
    });
  });
});
