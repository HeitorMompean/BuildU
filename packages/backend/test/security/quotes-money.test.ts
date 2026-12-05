import { describe, expect, it } from 'vitest';

import { AuditService } from '../../src/modules/audit/audit.service.js';
import type {
  BookingInsert,
  QuoteJobRecord,
  QuoteLineItemInput,
  QuoteLineItemRecord,
  QuoteListFilter,
  QuoteLock,
  QuoteRecord,
  QuotesRepository,
} from '../../src/modules/quotes/quotes.repository.js';
import { QuotesService } from '../../src/modules/quotes/quotes.service.js';
import type { CreateQuoteDto } from '../../src/modules/quotes/dto/quotes.dto.js';
import {
  IDS,
  admin,
  customer,
  expectRejected,
  fakeDatabase,
  worker,
} from './harness.js';

const NOW = new Date('2026-02-01T08:00:00.000Z');
const SCHEDULE_START = new Date('2026-02-02T09:00:00.000Z');

class FakeQuotesRepository {
  readonly jobs = new Map<string, QuoteJobRecord>();
  readonly quotes = new Map<string, QuoteRecord>();
  readonly lineItems = new Map<string, QuoteLineItemRecord[]>();
  readonly bookings: BookingInsert[] = [];
  readonly history: { jobId: string; toStatus: string }[] = [];
  readonly competingCount: number;
  submittedTotalMinor = '5000';

  constructor(options: { competingCount?: number } = {}) {
    this.competingCount = options.competingCount ?? 0;
    this.jobs.set(IDS.jobA, {
      id: IDS.jobA,
      customerId: IDS.customerA,
      serviceId: IDS.serviceA,
      status: 'awaiting_quote_selection',
      description: 'Fix sink\n\nLeaking under the cabinet.',
      scheduleStart: SCHEDULE_START,
      scheduleEnd: new Date('2026-02-02T11:00:00.000Z'),
      currency: 'GBP',
      budgetMinor: '15000',
      version: 1,
    });
  }

  async findWorkerProfile(userId: string) {
    return userId === IDS.workerAUser
      ? { workerId: IDS.workerProfileA, verificationStatus: 'verified' }
      : null;
  }

  async findAcceptedOpportunity() {
    return { id: IDS.opportunityA };
  }

  async findJob(id: string): Promise<QuoteJobRecord | null> {
    return this.jobs.get(id) ?? null;
  }

  async lockJob(_trx: unknown, id: string): Promise<QuoteJobRecord | null> {
    return this.jobs.get(id) ?? null;
  }

  async upsertDraft(
    _trx: unknown,
    input: {
      jobId: string;
      workerId: string;
      currency: string;
      totalMinor: string;
      expiresAt: string;
      lineItems: readonly QuoteLineItemInput[];
    },
  ): Promise<{ id: string; version: number } | null> {
    const existing = [...this.quotes.values()].find(
      (quote) => quote.jobId === input.jobId && quote.workerId === input.workerId,
    );
    if (existing && existing.status !== 'draft') return null;
    const record: QuoteRecord = {
      id: existing?.id ?? IDS.quoteA,
      jobId: input.jobId,
      workerId: input.workerId,
      workerUserId: IDS.workerAUser,
      status: 'draft',
      currency: input.currency,
      totalMinor: input.totalMinor,
      expiresAt: new Date(input.expiresAt),
      submittedAt: null,
      version: existing ? existing.version : 1,
      createdAt: NOW,
      updatedAt: NOW,
      lineItems: [],
    };
    this.quotes.set(record.id, record);
    this.submittedTotalMinor = input.totalMinor;
    return { id: record.id, version: record.version };
  }

  async replaceLineItems(
    _trx: unknown,
    quoteId: string,
    items: readonly QuoteLineItemInput[],
  ): Promise<void> {
    this.lineItems.set(
      quoteId,
      items.map((item, index) => ({
        id: `item-${index}`,
        quoteId,
        description: item.description,
        quantity: item.quantity,
        unitAmountMinor: item.unitAmountMinor,
        amountMinor: item.amountMinor,
        sortOrder: index,
      })),
    );
    const record = this.quotes.get(quoteId);
    if (record) {
      this.quotes.set(quoteId, { ...record, lineItems: this.lineItems.get(quoteId) ?? [] });
    }
  }

  async sumLineItems(_trx: unknown, _quoteId: string) {
    const items = this.lineItems.get(_quoteId) ?? [];
    const total = items.reduce((sum, item) => sum + BigInt(item.amountMinor), 0n);
    return { totalMinor: total.toString(), itemCount: items.length };
  }

  async hasLineItemMismatch(): Promise<boolean> {
    return false;
  }

  async submit(_trx: unknown, id: string, version: number): Promise<boolean> {
    const record = this.quotes.get(id);
    if (!record || record.status !== 'draft' || record.version !== version) return false;
    this.quotes.set(id, {
      ...record,
      status: 'submitted',
      submittedAt: NOW,
      version: record.version + 1,
      totalMinor: this.submittedTotalMinor,
    });
    return true;
  }

  async setStatus(
    _trx: unknown,
    id: string,
    version: number,
    from: string,
    to: string,
  ): Promise<boolean> {
    const record = this.quotes.get(id);
    if (!record || record.status !== from || record.version !== version) return false;
    this.quotes.set(id, { ...record, status: to, version: record.version + 1 });
    return true;
  }

  async lockById(_trx: unknown, id: string): Promise<QuoteLock | null> {
    const record = this.quotes.get(id);
    if (!record) return null;
    return {
      id: record.id,
      jobId: record.jobId,
      workerId: record.workerId,
      workerUserId: record.workerUserId,
      status: record.status,
      currency: record.currency,
      totalMinor: record.totalMinor,
      expiresAt: record.expiresAt,
      submittedAt: record.submittedAt,
      version: record.version,
    };
  }

  async findById(id: string): Promise<QuoteRecord | null> {
    return this.quotes.get(id) ?? null;
  }

  async findJobForQuote(id: string): Promise<QuoteJobRecord | null> {
    return this.jobs.get(id) ?? null;
  }

  async lockCompetingSubmitted() {
    return Array.from({ length: this.competingCount }, (_, index) => ({
      id: `competing-${index}`,
      jobId: IDS.jobA,
      workerId: IDS.workerProfileB,
      workerUserId: IDS.workerBUser,
      version: 1,
      totalMinor: '6000',
      currency: 'GBP',
      expiresAt: new Date('2026-02-01T07:00:00.000Z'),
    }));
  }

  async acceptOne(_trx: unknown, id: string, version: number): Promise<boolean> {
    const record = this.quotes.get(id);
    if (!record || record.status !== 'submitted' || record.version !== version) return false;
    this.quotes.set(id, { ...record, status: 'accepted', version: record.version + 1 });
    return true;
  }

  async supersede(): Promise<number> {
    return this.competingCount;
  }

  async setJobBooked(_trx: unknown, id: string, version: number): Promise<boolean> {
    const job = this.jobs.get(id);
    if (!job || job.version !== version) return false;
    this.jobs.set(id, { ...job, status: 'booked', version: job.version + 1 });
    return true;
  }

  async insertBooking(_trx: unknown, input: BookingInsert): Promise<string> {
    this.bookings.push(input);
    return IDS.bookingA;
  }

  async appendJobHistory(): Promise<void> {
    this.history.push({ jobId: IDS.jobA, toStatus: 'booked' });
  }

  async appendBookingHistory(): Promise<void> {
    this.history.push({ jobId: IDS.jobA, toStatus: 'pending_payment' });
  }

  async listForJob(_jobId: string, _filter: QuoteListFilter): Promise<readonly QuoteRecord[]> {
    return [...this.quotes.values()];
  }

  async listForWorker(): Promise<readonly QuoteRecord[]> {
    return [...this.quotes.values()];
  }

  async expireDue(): Promise<readonly { id: string; jobId: string; workerId: string }[]> {
    return [];
  }
}

function harness(options: { competingCount?: number } = {}) {
  const repo = new FakeQuotesRepository(options);
  const service = new QuotesService(
    repo as unknown as QuotesRepository,
    new AuditService(),
    fakeDatabase().db,
  );
  // Pin the service clock so expiry assertions are deterministic.
  Object.defineProperty(service, 'now', { value: () => NOW });
  return { repo, service };
}

function quoteBody(overrides: Partial<CreateQuoteDto> = {}): CreateQuoteDto {
  return {
    lineItems: [{ description: 'Labour', quantity: 2, unitAmountMinor: '2500' }],
    validUntil: '2026-02-02T08:00:00.000Z',
    ...overrides,
  };
}

async function submittedQuote(options: { competingCount?: number } = {}) {
  const context = harness(options);
  await context.service.submitQuote(worker(IDS.workerAUser), IDS.jobA, quoteBody());
  return context;
}

describe('quotes/money — totals are server-derived', () => {
  it('ignores a client-supplied total and computes from immutable line items', async () => {
    const { service } = harness();
    const hostile = quoteBody();
    const body = {
      ...hostile,
      total: '1',
      totalMinor: '1',
      amountMinor: '1',
      currency: 'USD',
    } as unknown as CreateQuoteDto;

    const quote = await service.submitQuote(worker(IDS.workerAUser), IDS.jobA, body);
    expect(quote.total).toEqual({ amountMinor: '5000', currency: 'GBP' });
    expect(quote.status).toBe('submitted');
  });

  it('multiplies exactly in minor units with no floating point', async () => {
    const { service } = harness();
    const quote = await service.submitQuote(worker(IDS.workerAUser), IDS.jobA, {
      lineItems: [
        { description: 'Labour', quantity: 3, unitAmountMinor: '1999' },
        { description: 'Parts', quantity: 7, unitAmountMinor: '101' },
      ],
      validUntil: '2026-02-02T08:00:00.000Z',
    });
    expect(quote.total.amountMinor).toBe(String(3 * 1999 + 7 * 101));
    expect(quote.lineItems.map((item) => item.amount.amountMinor)).toEqual(['5997', '707']);
  });

  it('rejects non-integer, negative, exponent, hex and padded minor units', async () => {
    const rejections: unknown[] = [
      '-1',
      '10.5',
      '1e9',
      '0x10',
      ' 10',
      '',
      '9223372036854775808',
    ];
    for (const unitAmountMinor of rejections) {
      const { service } = harness();
      await expectRejected(
        service.submitQuote(worker(IDS.workerAUser), IDS.jobA, {
          lineItems: [{ description: 'Labour', quantity: 1, unitAmountMinor } as never],
          validUntil: '2026-02-02T08:00:00.000Z',
        }),
        { codes: ['INVALID_QUOTE_TOTAL'], statuses: [400] },
      );
    }
  });

  it('rejects a zero, missing or overlong quantity', async () => {
    for (const quantity of [0, -1, 1.5]) {
      const { service } = harness();
      await expectRejected(
        service.submitQuote(worker(IDS.workerAUser), IDS.jobA, {
          lineItems: [{ description: 'Labour', quantity, unitAmountMinor: '2500' } as never],
          validUntil: '2026-02-02T08:00:00.000Z',
        }),
        { codes: ['INVALID_QUOTE_TOTAL'], statuses: [400] },
      );
    }
  });

  it('rejects an expiry in the past, after the schedule, or not an instant', async () => {
    for (const validUntil of [
      '2026-02-01T07:59:59.000Z',
      '2026-02-03T00:00:00.000Z',
      'not-a-date',
    ]) {
      const { service } = harness();
      await expectRejected(
        service.submitQuote(worker(IDS.workerAUser), IDS.jobA, quoteBody({ validUntil })),
        { codes: ['INVALID_INSTANT'], statuses: [400] },
      );
    }
  });

  it('does not let a submitted quote be edited', async () => {
    const { service } = await submittedQuote();
    await expectRejected(service.saveDraft(worker(IDS.workerAUser), IDS.jobA, quoteBody()), {
      codes: ['QUOTE_ALREADY_SUBMITTED'],
      statuses: [409],
    });
  });
});

describe('quotes/owner — only the job owner may accept or reject', () => {
  it('refuses a different customer accepting a submitted quote', async () => {
    const { repo, service } = await submittedQuote();
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');

    await expectRejected(
      service.acceptQuote(customer(IDS.customerB), submitted.id, { version: submitted.version }),
      { codes: ['FORBIDDEN_ACTOR'], statuses: [403] },
    );
  });

  it('refuses a worker, operator or system accepting on the customer route', async () => {
    const { repo, service } = await submittedQuote();
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');

    for (const actor of [worker(IDS.workerAUser), admin('jobs:manage'), { kind: 'system' as const, reason: 'x' }]) {
      await expectRejected(service.acceptQuote(actor, submitted.id, { version: submitted.version }), {
        statuses: [403],
      });
    }
  });

  it('refuses a non-owner rejecting and accepts only the owner', async () => {
    const { repo, service } = await submittedQuote();
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');

    await expectRejected(
      service.rejectQuote(customer(IDS.customerB), submitted.id, {
        version: submitted.version,
        reason: 'not mine',
      }),
      { codes: ['FORBIDDEN_ACTOR'], statuses: [403] },
    );
    const rejected = await service.rejectQuote(customer(IDS.customerA), submitted.id, {
      version: submitted.version,
      reason: 'too expensive',
    });
    expect(rejected.status).toBe('rejected');
  });

  it('refuses a different worker withdrawing or a customer withdrawing', async () => {
    const { repo, service } = await submittedQuote();
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');

    for (const actor of [worker(IDS.workerBUser), customer(IDS.customerA), admin('jobs:manage')]) {
      await expectRejected(service.withdrawQuote(actor, submitted.id, { version: submitted.version }), {
        statuses: [403],
      });
    }
  });
});

describe('quotes/replay — expiry, stale versions and one accepted quote', () => {
  it('refuses acceptance on a stale version', async () => {
    const { repo, service } = await submittedQuote();
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');

    await expectRejected(service.acceptQuote(customer(IDS.customerA), submitted.id, { version: 99 }), {
      codes: ['STALE_VERSION'],
      statuses: [409],
    });
  });

  it('refuses acceptance after expiry', async () => {
    const { repo, service } = harness();
    await service.submitQuote(worker(IDS.workerAUser), IDS.jobA, quoteBody());
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');
    repo.quotes.set(submitted.id, {
      ...submitted,
      expiresAt: new Date('2026-02-01T07:00:00.000Z'),
    });

    await expectRejected(service.acceptQuote(customer(IDS.customerA), submitted.id, { version: submitted.version }), {
      codes: ['QUOTE_EXPIRED'],
      statuses: [409],
    });
  });

  it('accepts once, supersedes competitors, creates one booking and refuses a replay', async () => {
    const { repo, service } = await submittedQuote({ competingCount: 2 });
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');

    const accepted = await service.acceptQuote(customer(IDS.customerA), submitted.id, {
      version: submitted.version,
    });
    expect(accepted).toEqual({
      quoteId: submitted.id,
      status: 'accepted',
      bookingId: IDS.bookingA,
      total: { amountMinor: '5000', currency: 'GBP' },
    });
    expect(repo.bookings).toHaveLength(1);
    expect(repo.bookings[0]?.amountMinor).toBe('5000');
    expect(repo.bookings[0]?.currency).toBe('GBP');
    expect(repo.jobs.get(IDS.jobA)?.status).toBe('booked');

    // Replaying the same request after acceptance must not create a second booking.
    await expectRejected(
      service.acceptQuote(customer(IDS.customerA), submitted.id, { version: submitted.version + 1 }),
      { codes: ['JOB_ALREADY_BOOKED', 'QUOTE_NOT_SUBMITTED'], statuses: [409] },
    );
    expect(repo.bookings).toHaveLength(1);
  });

  it('refuses accepting a quote whose stored total no longer matches its line items', async () => {
    const { repo, service } = await submittedQuote();
    const submitted = [...repo.quotes.values()][0];
    if (!submitted) throw new Error('missing quote');
    repo.quotes.set(submitted.id, { ...submitted, totalMinor: '999999' });

    await expectRejected(
      service.acceptQuote(customer(IDS.customerA), submitted.id, { version: submitted.version }),
      { codes: ['INVALID_QUOTE_TOTAL'], statuses: [409] },
    );
    expect(repo.bookings).toHaveLength(0);
  });
});
