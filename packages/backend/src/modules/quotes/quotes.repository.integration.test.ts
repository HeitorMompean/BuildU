import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  customerPrincipal,
  systemPrincipal,
  workerPrincipal,
} from '@hs/domain/src/index.js';
import {
  createTempDatabase,
  databaseAvailable,
  seedBase,
  type SeededBase,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { AuditService } from '../audit/audit.service.js';
import { QuotesRepository } from './quotes.repository.js';
import { QuotesService } from './quotes.service.js';

let temp: TempDatabase;
let base: SeededBase;
let service: QuotesService;

interface QuoteFixture {
  jobId: string;
  worker: { workerId: string; userId: string };
  competitor: { workerId: string; userId: string; quoteId: string };
}

async function seedWorkerWithAcceptedOpportunity(jobId: string): Promise<{
  workerId: string;
  userId: string;
}> {
  const unique = Math.random().toString(36).slice(2, 8);
  const user = await temp.db
    .insertInto('users')
    .values({ cognito_sub: `quote-${unique}`, email: `quote-${unique}@example.test` })
    .returning('id')
    .executeTakeFirstOrThrow();
  const worker = await temp.db
    .insertInto('worker_profiles')
    .values({
      user_id: user.id,
      display_name: `Worker ${unique}`,
      verification_status: 'verified',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await sql`
    INSERT INTO opportunities (job_id, worker_id, status, score, distance_meters, expires_at)
    VALUES (${jobId}, ${worker.id}, 'accepted', 80, 500, now() + interval '1 day')
  `.execute(temp.db);
  return { workerId: worker.id, userId: user.id };
}

async function seedQuoteFixture(): Promise<QuoteFixture> {
  const unique = Math.random().toString(36).slice(2, 8);
  const job = await sql<{ id: string }>`
    INSERT INTO jobs (
      customer_id, service_id, status, description, location, address_line,
      schedule_start, schedule_end, currency, budget_minor
    )
    VALUES (
      ${base.customerId}, ${base.serviceId}, 'awaiting_quote_selection',
      'Fix sink\n\nMy sink leaks badly under the cabinet.',
      ST_SetSRID(ST_MakePoint(-0.1278, 51.5074), 4326)::geography,
      '1 Test Street\nFlat 2\nLondon\nSW1A 1AA',
      now() + interval '1 day', now() + interval '1 day 2 hours', 'GBP', 15000
    )
    RETURNING id
  `.execute(temp.db);
  const jobId = job.rows[0]!.id;

  const worker = await seedWorkerWithAcceptedOpportunity(jobId);
  const competitor = await seedWorkerWithAcceptedOpportunity(jobId);

  const competitorQuote = await sql<{ id: string }>`
    INSERT INTO quotes (job_id, worker_id, status, currency, total_minor, expires_at, submitted_at)
    VALUES (
      ${jobId}, ${competitor.workerId}, 'submitted', 'GBP', 210000,
      now() + interval '4 hours', now()
    )
    RETURNING id
  `.execute(temp.db);
  const competitorQuoteId = competitorQuote.rows[0]!.id;
  await sql`
    INSERT INTO quote_line_items (quote_id, description, quantity, unit_amount_minor, amount_minor)
    VALUES (${competitorQuoteId}, ${`Competitor ${unique}`}, 1, 210000, 210000)
  `.execute(temp.db);

  return {
    jobId,
    worker,
    competitor: { ...competitor, quoteId: competitorQuoteId },
  };
}

function quoteBody(): {
  lineItems: { description: string; quantity: number; unitAmountMinor: string }[];
  validUntil: string;
  message: string;
} {
  return {
    lineItems: [
      { description: 'Labour', quantity: 2, unitAmountMinor: '90000' },
      { description: 'Parts', quantity: 1, unitAmountMinor: '15000' },
    ],
    // One hour ahead: after "now", before the job's scheduled start.
    validUntil: new Date(Date.now() + 3_600_000).toISOString(),
    message: 'Can start early',
  };
}

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r06_quotes');
  base = await seedBase(temp.db);
  service = new QuotesService(new QuotesRepository(temp.db), new AuditService(), temp.db);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('QuotesService (PostGIS)', () => {
  it('persists a server-derived total from immutable line items', async () => {
    const fixture = await seedQuoteFixture();
    const quote = await service.submitQuote(
      workerPrincipal(fixture.worker.userId as never),
      fixture.jobId,
      quoteBody(),
    );

    expect(quote.status).toBe('submitted');
    expect(quote.total).toEqual({ amountMinor: '195000', currency: 'GBP' });
    expect(quote.lineItems).toHaveLength(2);
    expect(quote.lineItems[0]?.amount).toEqual({ amountMinor: '180000', currency: 'GBP' });

    const stored = await sql<{ total_minor: string; status: string }>`
      SELECT total_minor::text AS total_minor, status FROM quotes WHERE id = ${quote.id}
    `.execute(temp.db);
    expect(stored.rows[0]).toEqual({ total_minor: '195000', status: 'submitted' });

    const items = await temp.db
      .selectFrom('quote_line_items')
      .select(['description', 'quantity', 'unit_amount_minor', 'amount_minor'])
      .where('quote_id', '=', quote.id)
      .orderBy('sort_order')
      .execute();
    expect(items).toEqual([
      { description: 'Labour', quantity: 2, unit_amount_minor: '180000', amount_minor: '180000' },
      { description: 'Parts', quantity: 1, unit_amount_minor: '15000', amount_minor: '15000' },
    ]);

    await expect(
      service.submitQuote(
        workerPrincipal(fixture.worker.userId as never),
        fixture.jobId,
        quoteBody(),
      ),
    ).rejects.toMatchObject({ code: 'QUOTE_ALREADY_SUBMITTED' });
  }, 30_000);

  it('rejects and withdraws with the right actor and records no duplicate status', async () => {
    const fixture = await seedQuoteFixture();
    const quote = await service.submitQuote(
      workerPrincipal(fixture.worker.userId as never),
      fixture.jobId,
      quoteBody(),
    );

    await expect(
      service.withdrawQuote(
        workerPrincipal(fixture.competitor.userId as never),
        quote.id,
        { version: quote.version },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR' });

    const rejected = await service.rejectQuote(
      customerPrincipal(base.customerId as never),
      fixture.competitor.quoteId,
      { version: 1, reason: 'covered elsewhere' },
    );
    expect(rejected.status).toBe('rejected');

    const withdrawn = await service.withdrawQuote(
      workerPrincipal(fixture.worker.userId as never),
      quote.id,
      { version: quote.version, reason: 'unavailable' },
    );
    expect(withdrawn.status).toBe('withdrawn');
  }, 30_000);

  it('accepts one quote, supersedes competitors, books the job, and creates one booking', async () => {
    const fixture = await seedQuoteFixture();
    const quote = await service.submitQuote(
      workerPrincipal(fixture.worker.userId as never),
      fixture.jobId,
      quoteBody(),
    );

    const accepted = await service.acceptQuote(
      customerPrincipal(base.customerId as never),
      quote.id,
      { version: quote.version },
    );
    expect(accepted.total).toEqual({ amountMinor: '195000', currency: 'GBP' });

    const job = await temp.db
      .selectFrom('jobs')
      .select(['status'])
      .where('id', '=', fixture.jobId)
      .executeTakeFirstOrThrow();
    expect(job.status).toBe('booked');

    const quotes = await temp.db
      .selectFrom('quotes')
      .select(['id', 'status'])
      .where('job_id', '=', fixture.jobId)
      .execute();
    expect(quotes.filter((row) => row.status === 'accepted').map((row) => row.id)).toEqual([
      quote.id,
    ]);
    expect(quotes.find((row) => row.id === fixture.competitor.quoteId)?.status).toBe('superseded');

    const bookings = await temp.db
      .selectFrom('bookings')
      .select(['id', 'status', 'amount_minor', 'currency', 'worker_id', 'quote_id'])
      .where('job_id', '=', fixture.jobId)
      .execute();
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({
      id: accepted.bookingId,
      status: 'pending_payment',
      amount_minor: '195000',
      currency: 'GBP',
      worker_id: fixture.worker.workerId,
      quote_id: quote.id,
    });

    const jobHistory = await temp.db
      .selectFrom('job_status_history')
      .select(['from_status', 'to_status'])
      .where('job_id', '=', fixture.jobId)
      .execute();
    expect(jobHistory).toContainEqual({
      from_status: 'awaiting_quote_selection',
      to_status: 'booked',
    });
    const bookingHistory = await temp.db
      .selectFrom('booking_status_history')
      .select(['from_status', 'to_status'])
      .where('booking_id', '=', accepted.bookingId)
      .execute();
    expect(bookingHistory).toEqual([{ from_status: null, to_status: 'pending_payment' }]);
  }, 30_000);

  it('serialises two concurrent acceptances into exactly one booking', async () => {
    const fixture = await seedQuoteFixture();
    const quote = await service.submitQuote(
      workerPrincipal(fixture.worker.userId as never),
      fixture.jobId,
      quoteBody(),
    );
    const customer = customerPrincipal(base.customerId as never);

    const results = await Promise.allSettled([
      service.acceptQuote(customer, quote.id, { version: quote.version }),
      service.acceptQuote(customer, quote.id, { version: quote.version }),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0]?.reason as { code?: string }).code).toBe('STALE_VERSION');

    const bookings = await temp.db
      .selectFrom('bookings')
      .select(['id'])
      .where('job_id', '=', fixture.jobId)
      .execute();
    expect(bookings).toHaveLength(1);

    const acceptedCount = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM quotes
      WHERE job_id = ${fixture.jobId} AND status = 'accepted'
    `.execute(temp.db);
    expect(acceptedCount.rows[0]?.count).toBe(1);
  }, 30_000);

  it('refuses acceptance when the job was cancelled concurrently', async () => {
    const fixture = await seedQuoteFixture();
    const quote = await service.submitQuote(
      workerPrincipal(fixture.worker.userId as never),
      fixture.jobId,
      quoteBody(),
    );
    await sql`UPDATE jobs SET status = 'cancelled' WHERE id = ${fixture.jobId}`.execute(temp.db);

    await expect(
      service.acceptQuote(customerPrincipal(base.customerId as never), quote.id, {
        version: quote.version,
      }),
    ).rejects.toMatchObject({ code: 'JOB_NOT_ACCEPTING_QUOTES' });

    const bookings = await temp.db
      .selectFrom('bookings')
      .select(['id'])
      .where('job_id', '=', fixture.jobId)
      .execute();
    expect(bookings).toHaveLength(0);
  }, 30_000);

  it('refuses an expired quote and the system sweep marks it expired', async () => {
    const fixture = await seedQuoteFixture();
    const quote = await service.submitQuote(
      workerPrincipal(fixture.worker.userId as never),
      fixture.jobId,
      quoteBody(),
    );
    await sql`
      UPDATE quotes SET expires_at = now() - interval '1 minute' WHERE id = ${quote.id}
    `.execute(temp.db);

    await expect(
      service.acceptQuote(customerPrincipal(base.customerId as never), quote.id, {
        version: quote.version,
      }),
    ).rejects.toMatchObject({ code: 'QUOTE_EXPIRED' });

    const expired = await service.expireDueQuotes(
      systemPrincipal('expiry-sweep'),
      new Date().toISOString(),
    );
    expect(expired).toBeGreaterThanOrEqual(1);
    const row = await temp.db
      .selectFrom('quotes')
      .select(['status'])
      .where('id', '=', quote.id)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('expired');
  }, 30_000);
});
