import { customerPrincipal, systemPrincipal, workerPrincipal } from '@hs/domain/src/index.js';
import type { Kysely, Transaction } from 'kysely';
import { describe, expect, it } from 'vitest';

import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  BookingInsert,
  QuoteJobRecord,
  QuoteLineItemInput,
  QuoteLineItemRecord,
  QuoteLock,
  QuoteRecord,
} from './quotes.repository.js';
import type { QuotesRepository } from './quotes.repository.js';
import { QuotesService } from './quotes.service.js';

const JOB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';
const OTHER_CUSTOMER_ID = '88888888-8888-4888-8888-888888888888';
const WORKER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_WORKER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const WORKER_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const QUOTE_ID = '11111111-1111-4111-8111-111111111111';
const COMPETING_ID = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-02-01T08:00:00.000Z');

function job(overrides: Partial<QuoteJobRecord> = {}): QuoteJobRecord {
  return {
    id: JOB_ID,
    customerId: CUSTOMER_ID,
    serviceId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    status: 'awaiting_quote_selection',
    description: 'Fix sink\n\nMy sink leaks badly under the cabinet.',
    scheduleStart: new Date('2026-02-02T09:00:00.000Z'),
    scheduleEnd: new Date('2026-02-02T11:00:00.000Z'),
    currency: 'GBP',
    budgetMinor: '15000',
    version: 3,
    ...overrides,
  };
}

function quote(overrides: Partial<QuoteRecord> = {}): QuoteRecord {
  return {
    id: QUOTE_ID,
    jobId: JOB_ID,
    workerId: WORKER_ID,
    workerUserId: WORKER_USER_ID,
    status: 'submitted',
    currency: 'GBP',
    totalMinor: '195000',
    expiresAt: new Date('2026-02-01T12:00:00.000Z'),
    submittedAt: new Date('2026-02-01T07:00:00.000Z'),
    version: 2,
    createdAt: new Date('2026-02-01T06:00:00.000Z'),
    updatedAt: new Date('2026-02-01T07:00:00.000Z'),
    lineItems: [],
    ...overrides,
  };
}

class FakeQuotesRepository {
  jobRecord: QuoteJobRecord | null = job();
  acceptedOpportunity = true;
  workerProfile: { workerId: string; verificationStatus: string } | null = {
    workerId: WORKER_ID,
    verificationStatus: 'verified',
  };
  storedQuote: QuoteRecord | null = null;
  storedItems: QuoteLineItemInput[] = [];
  competing: Array<{
    id: string;
    version: number;
    workerId: string;
    currency: string;
    totalMinor: string;
    expiresAt: Date;
  }> = [];
  booking: BookingInsert | null = null;
  jobHistory: Array<{ fromStatus: string; toStatus: string }> = [];
  bookingHistory: Array<{ bookingId: string }> = [];
  audits: unknown[] = [];

  async findWorkerProfile(): Promise<{ workerId: string; verificationStatus: string } | null> {
    return this.workerProfile;
  }

  async findJob(id: string): Promise<QuoteJobRecord | null> {
    return this.jobRecord && this.jobRecord.id === id ? this.jobRecord : null;
  }

  async lockJob(): Promise<QuoteJobRecord | null> {
    return this.jobRecord;
  }

  async findAcceptedOpportunity(): Promise<{ id: string; status: string } | null> {
    return this.acceptedOpportunity ? { id: 'opp', status: 'accepted' } : null;
  }

  async findById(id: string): Promise<QuoteRecord | null> {
    if (this.storedQuote && this.storedQuote.id === id) {
      return this.materialize(this.storedQuote);
    }
    const record = quote();
    return record.id === id ? this.materialize(record) : null;
  }

  async lockById(_trx: Transaction<DB>, id: string): Promise<QuoteLock | null> {
    const record = this.storedQuote ?? quote();
    if (record.id !== id) return null;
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

  async sumLineItems(): Promise<{ totalMinor: string; itemCount: number }> {
    const total = this.storedItems.reduce(
      (sum, item) => sum + BigInt(item.amountMinor),
      0n,
    );
    return { totalMinor: total.toString(), itemCount: this.storedItems.length };
  }

  async hasLineItemMismatch(): Promise<boolean> {
    return false;
  }

  async upsertDraft(
    _trx: Transaction<DB>,
    input: {
      jobId: string;
      workerId: string;
      currency: string;
      totalMinor: string;
      expiresAt: string;
      lineItems: readonly QuoteLineItemInput[];
    },
  ): Promise<{ id: string; version: number } | null> {
    if (this.storedQuote && this.storedQuote.status !== 'draft') return null;
    this.storedItems = [...input.lineItems];
    const version = this.storedQuote ? this.storedQuote.version + 1 : 1;
    this.storedQuote = quote({
      status: 'draft',
      totalMinor: input.totalMinor,
      expiresAt: new Date(input.expiresAt),
      submittedAt: null,
      version,
    });
    return { id: QUOTE_ID, version };
  }

  async replaceLineItems(
    _trx: Transaction<DB>,
    _quoteId: string,
    items: readonly QuoteLineItemInput[],
  ): Promise<void> {
    this.storedItems = [...items];
  }

  async submit(): Promise<boolean> {
    if (!this.storedQuote || this.storedQuote.status !== 'draft') return false;
    this.storedQuote = {
      ...this.storedQuote,
      status: 'submitted',
      submittedAt: NOW,
      version: this.storedQuote.version + 1,
    };
    return true;
  }

  async setStatus(
    _trx: Transaction<DB>,
    _id: string,
    _expectedVersion: number,
    fromStatus: string,
    toStatus: string,
  ): Promise<boolean> {
    const record = this.storedQuote ?? quote();
    if (record.status !== fromStatus) return false;
    this.storedQuote = { ...record, status: toStatus, version: record.version + 1 };
    return true;
  }

  async acceptOne(_trx: Transaction<DB>, _id: string, expectedVersion: number): Promise<boolean> {
    if (!this.storedQuote || this.storedQuote.version !== expectedVersion) return false;
    this.storedQuote = {
      ...this.storedQuote,
      status: 'accepted',
      version: this.storedQuote.version + 1,
    };
    return true;
  }

  async lockCompetingSubmitted(): Promise<typeof this.competing> {
    return this.competing;
  }

  async supersede(): Promise<number> {
    return this.competing.length;
  }

  async setJobBooked(_trx: Transaction<DB>, _jobId: string, expectedVersion: number): Promise<boolean> {
    if (!this.jobRecord || this.jobRecord.version !== expectedVersion) return false;
    this.jobRecord = { ...this.jobRecord, status: 'booked', version: expectedVersion + 1 };
    return true;
  }

  async insertBooking(_trx: Transaction<DB>, input: BookingInsert): Promise<string> {
    this.booking = input;
    return input.id;
  }

  async appendBookingHistory(
    _trx: Transaction<DB>,
    entry: { bookingId: string },
  ): Promise<void> {
    this.bookingHistory.push({ bookingId: entry.bookingId });
  }

  async appendJobHistory(
    _trx: Transaction<DB>,
    entry: { fromStatus: string; toStatus: string },
  ): Promise<void> {
    this.jobHistory.push({ fromStatus: entry.fromStatus, toStatus: entry.toStatus });
  }

  async listForJob(): Promise<readonly QuoteRecord[]> {
    return this.storedQuote ? [this.materialize(this.storedQuote)] : [];
  }

  async listForWorker(): Promise<readonly QuoteRecord[]> {
    return this.storedQuote ? [this.materialize(this.storedQuote)] : [];
  }

  async listForAdmin(): Promise<readonly QuoteRecord[]> {
    return this.storedQuote ? [this.materialize(this.storedQuote)] : [];
  }

  async expireDue(
    _trx: Transaction<DB>,
    at: string,
  ): Promise<readonly { id: string; jobId: string; workerId: string }[]> {
    const record = this.storedQuote;
    if (!record || record.status !== 'submitted' || record.expiresAt.getTime() > Date.parse(at)) {
      return [];
    }
    this.storedQuote = { ...record, status: 'expired', version: record.version + 1 };
    return [{ id: record.id, jobId: record.jobId, workerId: record.workerId }];
  }

  private materialize(record: QuoteRecord): QuoteRecord {
    const lineItems: QuoteLineItemRecord[] = this.storedItems.map((item, index) => ({
      id: `item-${index}`,
      quoteId: record.id,
      description: item.description,
      quantity: item.quantity,
      unitAmountMinor: item.unitAmountMinor,
      amountMinor: item.amountMinor,
      sortOrder: index,
    }));
    const total = this.storedItems.reduce((sum, item) => sum + BigInt(item.amountMinor), 0n);
    return { ...record, totalMinor: total.toString(), lineItems };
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

class FixedClockQuotesService extends QuotesService {
  constructor(
    repo: FakeQuotesRepository,
    audit: AuditService,
    db: Kysely<DB>,
    private readonly fixed: Date,
  ) {
    super(repo as unknown as QuotesRepository, audit, db);
  }

  protected override now(): Date {
    return this.fixed;
  }
}

function build(): { service: QuotesService; repo: FakeQuotesRepository; audit: AuditService } {
  const repo = new FakeQuotesRepository();
  const audit = new AuditService();
  const recorded: unknown[] = [];
  audit.record = async (event: unknown) => {
    recorded.push(event);
  };
  const service = new FixedClockQuotesService(repo, audit, fakeDb(), NOW);
  return { service, repo, audit };
}

const worker = workerPrincipal(WORKER_USER_ID as never);
const otherWorker = workerPrincipal(OTHER_WORKER_USER_ID as never);
const customer = customerPrincipal(CUSTOMER_ID as never);
const otherCustomer = customerPrincipal(OTHER_CUSTOMER_ID as never);
const system = systemPrincipal('test');

const createBody = {
  lineItems: [
    { description: 'Labour', quantity: 2, unitAmountMinor: '90000' },
    { description: 'Parts', quantity: 1, unitAmountMinor: '15000' },
  ],
  validUntil: '2026-02-01T11:00:00.000Z',
  message: 'Can start early',
};

describe('QuotesService.submitQuote', () => {
  it('derives the total from line items in exact minor units', async () => {
    const { service, repo } = build();
    const result = await service.submitQuote(worker, JOB_ID, createBody);

    expect(repo.storedItems).toEqual([
      {
        description: 'Labour',
        quantity: 2,
        unitAmountMinor: '90000',
        amountMinor: '180000',
      },
      { description: 'Parts', quantity: 1, unitAmountMinor: '15000', amountMinor: '15000' },
    ]);
    expect(result.total).toEqual({ amountMinor: '195000', currency: 'GBP' });
    expect(result.status).toBe('submitted');
  });

  it('rejects non-worker actors, unverified workers, and unaccepted opportunities', async () => {
    const { service, repo } = build();
    await expect(service.submitQuote(customer, JOB_ID, createBody)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    repo.workerProfile = { workerId: WORKER_ID, verificationStatus: 'pending' };
    await expect(service.submitQuote(worker, JOB_ID, createBody)).rejects.toMatchObject({
      code: 'WORKER_NOT_VERIFIED',
    });

    repo.workerProfile = { workerId: WORKER_ID, verificationStatus: 'verified' };
    repo.acceptedOpportunity = false;
    await expect(service.submitQuote(worker, JOB_ID, createBody)).rejects.toMatchObject({
      code: 'OPPORTUNITY_NOT_ACCEPTED',
    });
  });

  it('rejects a job that is no longer accepting quotes', async () => {
    const { service, repo } = build();
    repo.jobRecord = job({ status: 'booked' });
    await expect(service.submitQuote(worker, JOB_ID, createBody)).rejects.toMatchObject({
      code: 'JOB_NOT_ACCEPTING_QUOTES',
    });
  });

  it('rejects a zero total and an expiry after the scheduled start', async () => {
    const { service } = build();
    await expect(
      service.submitQuote(worker, JOB_ID, {
        ...createBody,
        lineItems: [{ description: 'Free', quantity: 1, unitAmountMinor: '0' }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_QUOTE_TOTAL' });

    await expect(
      service.submitQuote(worker, JOB_ID, { ...createBody, validUntil: '2026-03-01T00:00:00.000Z' }),
    ).rejects.toMatchObject({ code: 'INVALID_INSTANT' });
  });

  it('refuses to edit or resubmit a submitted quote', async () => {
    const { service, repo } = build();
    await service.submitQuote(worker, JOB_ID, createBody);
    repo.storedQuote = quote({ status: 'submitted', version: 2 });
    await expect(service.submitQuote(worker, JOB_ID, createBody)).rejects.toMatchObject({
      code: 'QUOTE_ALREADY_SUBMITTED',
    });
  });
});

describe('QuotesService quote decisions', () => {
  function withQuote(overrides: Partial<QuoteRecord> = {}): {
    service: QuotesService;
    repo: FakeQuotesRepository;
  } {
    const built = build();
    built.repo.storedQuote = quote(overrides);
    built.repo.storedItems = [
      { description: 'Labour', quantity: 2, unitAmountMinor: '90000', amountMinor: '180000' },
      { description: 'Parts', quantity: 1, unitAmountMinor: '15000', amountMinor: '15000' },
    ];
    return built;
  }

  it('lets only the owning customer reject', async () => {
    const { service, repo } = withQuote();
    await expect(
      service.rejectQuote(otherCustomer, QUOTE_ID, { version: 2, reason: 'too expensive' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR' });

    const rejected = await service.rejectQuote(customer, QUOTE_ID, {
      version: 2,
      reason: 'too expensive',
    });
    expect(rejected.status).toBe('rejected');
    expect(repo.storedQuote?.status).toBe('rejected');
  });

  it('lets only the quoting worker withdraw', async () => {
    const { service } = withQuote();
    await expect(
      service.withdrawQuote(otherWorker, QUOTE_ID, { version: 2 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR' });

    const withdrawn = await service.withdrawQuote(worker, QUOTE_ID, { version: 2 });
    expect(withdrawn.status).toBe('withdrawn');
  });

  it('rejects a stale decision version', async () => {
    const { service } = withQuote();
    await expect(
      service.rejectQuote(customer, QUOTE_ID, { version: 1, reason: 'stale' }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });
  });

  it('refuses to accept an expired quote', async () => {
    const { service } = withQuote({ expiresAt: new Date('2026-02-01T07:59:00.000Z') });
    await expect(service.acceptQuote(customer, QUOTE_ID, { version: 2 })).rejects.toMatchObject({
      code: 'QUOTE_EXPIRED',
    });
  });

  it('accepts one quote, supersedes competitors, books the job, and creates one booking', async () => {
    const { service, repo } = withQuote();
    repo.competing = [
      {
        id: COMPETING_ID,
        version: 1,
        workerId: '99999999-9999-4999-8999-999999999999',
        currency: 'GBP',
        totalMinor: '210000',
        expiresAt: new Date('2026-02-01T12:00:00.000Z'),
      },
    ];

    const accepted = await service.acceptQuote(customer, QUOTE_ID, { version: 2 });
    expect(accepted).toMatchObject({
      quoteId: QUOTE_ID,
      status: 'accepted',
      total: { amountMinor: '195000', currency: 'GBP' },
    });
    expect(repo.storedQuote?.status).toBe('accepted');
    expect(repo.jobRecord?.status).toBe('booked');
    expect(repo.booking).toMatchObject({
      jobId: JOB_ID,
      quoteId: QUOTE_ID,
      customerId: CUSTOMER_ID,
      workerId: WORKER_ID,
      currency: 'GBP',
      amountMinor: '195000',
      scheduledStart: '2026-02-02T09:00:00.000Z',
      scheduledEnd: '2026-02-02T11:00:00.000Z',
    });
    expect(repo.jobHistory).toEqual([{ fromStatus: 'awaiting_quote_selection', toStatus: 'booked' }]);
    expect(repo.bookingHistory).toHaveLength(1);
  });

  it('refuses a second acceptance after the job is booked', async () => {
    const { service } = withQuote();
    await service.acceptQuote(customer, QUOTE_ID, { version: 2 });
    // A retry with the same token loses the optimistic version check; a caller
    // that re-reads the accepted quote sees the booked job instead.
    await expect(service.acceptQuote(customer, QUOTE_ID, { version: 2 })).rejects.toMatchObject({
      code: 'STALE_VERSION',
    });
    await expect(service.acceptQuote(customer, QUOTE_ID, { version: 3 })).rejects.toMatchObject({
      code: 'JOB_ALREADY_BOOKED',
    });
  });

  it('refuses acceptance by a non-owner or when the job was cancelled concurrently', async () => {
    const { service, repo } = withQuote();
    await expect(
      service.acceptQuote(otherCustomer, QUOTE_ID, { version: 2 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR' });

    repo.competing = [];
    repo.jobRecord = job({ status: 'cancelled' });
    await expect(service.acceptQuote(customer, QUOTE_ID, { version: 2 })).rejects.toMatchObject({
      code: 'JOB_NOT_ACCEPTING_QUOTES',
    });
  });

  it('sweeps expired quotes only for the system actor', async () => {
    const { service, repo } = withQuote();
    await expect(service.expireDueQuotes(worker)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const expired = await service.expireDueQuotes(system, '2026-02-01T13:00:00.000Z');
    expect(expired).toBe(1);
    expect(repo.storedQuote?.status).toBe('expired');
  });
});
