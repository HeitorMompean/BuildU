/**
 * Data-layer adversarial tests. They need a real PostgreSQL/PostGIS instance
 * (the CI `database` job) and skip cleanly everywhere else.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '../../src/database/__tests__/helpers.js';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { BookingsService } from '../../src/modules/bookings/bookings.service.js';
import { BookingsRepository } from '../../src/modules/bookings/bookings.repository.js';
import type { CatalogService } from '../../src/modules/catalog/catalog.service.js';
import { JobsService } from '../../src/modules/jobs/jobs.service.js';
import { JobsRepository } from '../../src/modules/jobs/jobs.repository.js';
import { MatchingRepository } from '../../src/modules/matching/matching.repository.js';
import { MatchingService } from '../../src/modules/matching/matching.service.js';
import { RankingService } from '../../src/modules/matching/ranking.service.js';
import { MediaRepository } from '../../src/modules/media/media.repository.js';
import { MediaService } from '../../src/modules/media/media.service.js';
import { QuotesRepository } from '../../src/modules/quotes/quotes.repository.js';
import { QuotesService } from '../../src/modules/quotes/quotes.service.js';
import { InMemoryStorage } from '../../src/providers/storage/in-memory-storage.js';
import { IDS, customer, expectRejected, worker } from './harness.js';

const READY_MEDIA_B = '19191919-1919-4191-8191-191919191919';
const ADDRESS = '1 Secret Street\nFlat 9\nLondon\nSW1A 1AA';
const LAT = 51.5074;
const LON = -0.1278;

let temp: TempDatabase;
let fixtures: Fixtures;
let quotes: QuotesService;
let matching: MatchingService;
let bookings: BookingsService;
let media: MediaService;
let jobs: JobsService;

interface Fixtures {
  readonly jobA: string;
  readonly jobD: string;
  readonly quoteA: string;
  readonly quoteB: string;
  readonly quoteC: string;
  readonly quoteD: string;
  readonly opportunityA: string;
  readonly opportunityExpired: string;
  readonly opportunityG: string;
  readonly bookingF: string;
  readonly quoteH1: string;
  readonly quoteH2: string;
}

async function createUser(
  db: TempDatabase['db'],
  sub: string,
  id: string,
): Promise<string> {
  // The adversarial principals are fixed ids in `IDS`; seeding them with a
  // generated id would make every `customer(IDS.customerA)` call a stranger.
  const row = await db
    .insertInto('users')
    .values({ id, cognito_sub: sub, email: `${sub}@example.test` })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function createWorker(
  db: TempDatabase['db'],
  userId: string,
  status: string,
  serviceId: string,
  workerId: string,
): Promise<string> {
  const row = await db
    .insertInto('worker_profiles')
    .values({ id: workerId, user_id: userId, display_name: workerId, verification_status: status })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db.insertInto('worker_skills').values({ worker_id: row.id, service_id: serviceId }).execute();
  await sql`
    INSERT INTO worker_service_areas (worker_id, center, radius_meters)
    VALUES (${row.id}, ST_SetSRID(ST_MakePoint(${LON}, ${LAT}), 4326)::geography, 20000)
  `.execute(db);
  return row.id;
}

async function createJob(
  db: TempDatabase['db'],
  customerId: string,
  serviceId: string,
  status = 'matching',
): Promise<string> {
  const result = await sql<{ id: string }>`
    INSERT INTO jobs (
      customer_id, service_id, status, description, location, address_line,
      schedule_start, schedule_end, currency, budget_minor
    )
    VALUES (
      ${customerId}, ${serviceId}, ${status}, ${'Fix the sink\n\nIt leaks badly.'},
      ST_SetSRID(ST_MakePoint(${LON}, ${LAT}), 4326)::geography, ${ADDRESS},
      now() + interval '1 day', now() + interval '1 day 2 hours', 'GBP', 15000
    )
    RETURNING id
  `.execute(db);
  return result.rows[0]!.id;
}

async function createQuote(
  db: TempDatabase['db'],
  jobId: string,
  workerId: string,
  totalMinor: string,
): Promise<string> {
  // `quotes_submitted_after_creation` compares submitted_at with the
  // microsecond-precision default now(); a JS Date is only millisecond
  // precision, so the two can differ by microseconds. Pin both columns to the
  // same instant instead of relying on the default.
  const createdAt = new Date(Date.now() - 60_000);
  const quote = await db
    .insertInto('quotes')
    .values({
      job_id: jobId,
      worker_id: workerId,
      status: 'submitted',
      currency: 'GBP',
      total_minor: totalMinor,
      expires_at: new Date(Date.now() + 30 * 60_000),
      submitted_at: createdAt,
      created_at: createdAt,
      version: 2,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('quote_line_items')
    .values({
      quote_id: quote.id,
      description: 'Labour',
      quantity: 1,
      unit_amount_minor: totalMinor,
      amount_minor: totalMinor,
    })
    .execute();
  return quote.id;
}

async function createOpportunity(
  db: TempDatabase['db'],
  jobId: string,
  workerId: string,
  expiresInMs: number,
): Promise<string> {
  const row = await db
    .insertInto('opportunities')
    .values({
      job_id: jobId,
      worker_id: workerId,
      status: 'pending',
      score: '80.00',
      distance_meters: 1000,
      rank: 1,
      expires_at: new Date(Date.now() + expiresInMs),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function countBookingsForJob(db: TempDatabase['db'], jobId: string): Promise<number> {
  const result = await sql<{ count: number }>`
    SELECT count(*)::int AS count FROM bookings WHERE job_id = ${jobId}::uuid
  `.execute(db);
  return result.rows[0]?.count ?? -1;
}

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r06_security');

  const category = await temp.db
    .insertInto('service_categories')
    .values({ slug: 'security-home', name: 'Home services' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const service = await temp.db
    .insertInto('services')
    .values({ category_id: category.id, slug: 'security-sink', name: 'Sink repair' })
    .returning('id')
    .executeTakeFirstOrThrow();

  const userA = await createUser(temp.db, 'sec-customer-a', IDS.customerA);
  const userB = await createUser(temp.db, 'sec-customer-b', IDS.customerB);
  const workerAUser = await createUser(temp.db, 'sec-worker-a', IDS.workerAUser);
  const workerBUser = await createUser(temp.db, 'sec-worker-b', IDS.workerBUser);
  const unverifiedUser = await createUser(
    temp.db,
    'sec-worker-unverified',
    IDS.unverifiedWorkerUser,
  );

  const workerProfileA = await createWorker(temp.db, workerAUser, 'verified', service.id, IDS.workerProfileA);
  const workerProfileB = await createWorker(temp.db, workerBUser, 'verified', service.id, IDS.workerProfileB);
  await createWorker(temp.db, unverifiedUser, 'pending', service.id, IDS.workerProfileUnverified);

  const jobA = await createJob(temp.db, userA, service.id, 'awaiting_quote_selection');
  const jobB = await createJob(temp.db, userB, service.id);
  const jobC = await createJob(temp.db, userA, service.id);
  const jobD = await createJob(temp.db, userA, service.id, 'awaiting_quote_selection');
  const jobE = await createJob(temp.db, userB, service.id, 'awaiting_quote_selection');
  const jobF = await createJob(temp.db, userA, service.id);
  const jobG = await createJob(temp.db, userA, service.id);
  const jobH = await createJob(temp.db, userA, service.id, 'awaiting_quote_selection');

  const opportunityA = await createOpportunity(temp.db, jobA, workerProfileA, 60 * 60_000);
  const opportunityExpired = await createOpportunity(temp.db, jobC, workerProfileA, -60 * 60_000);
  const opportunityG = await createOpportunity(temp.db, jobG, workerProfileA, 60 * 60_000);
  await createOpportunity(temp.db, jobB, workerProfileB, 60 * 60_000);

  const quoteA = await createQuote(temp.db, jobA, workerProfileA, '5000');
  const quoteB = await createQuote(temp.db, jobA, workerProfileB, '6000');
  const quoteC = await createQuote(temp.db, jobE, workerProfileB, '7000');
  const quoteD = await createQuote(temp.db, jobD, workerProfileA, '4000');
  const quoteF = await createQuote(temp.db, jobF, workerProfileA, '3000');
  const quoteH1 = await createQuote(temp.db, jobH, workerProfileA, '2500');
  const quoteH2 = await createQuote(temp.db, jobH, workerProfileB, '2600');

  const bookingF = await temp.db
    .insertInto('bookings')
    .values({
      id: IDS.bookingA,
      job_id: jobF,
      quote_id: quoteF,
      customer_id: userA,
      worker_id: workerProfileA,
      status: 'pending_payment',
      scheduled_start: new Date(Date.now() + 86_400_000),
      scheduled_end: new Date(Date.now() + 90_000_000),
      currency: 'GBP',
      amount_minor: '3000',
    })
    .returning('id')
    .executeTakeFirstOrThrow();

  await temp.db
    .insertInto('booking_status_history')
    .values({ booking_id: bookingF.id, from_status: null, to_status: 'pending_payment' })
    .execute();
  await temp.db
    .insertInto('job_status_history')
    .values({ job_id: jobA, from_status: null, to_status: 'matching' })
    .execute();

  await temp.db
    .insertInto('media_assets')
    .values({
      id: IDS.mediaA,
      owner_user_id: userA,
      purpose: 'job_photo',
      status: 'quarantine',
      object_key: `quarantine/${IDS.mediaA}/synthetic-token`,
      content_type: 'image/png',
      byte_size: '128',
      checksum_sha256: 'a'.repeat(64),
    })
    .execute();
  await temp.db
    .insertInto('media_assets')
    .values({
      id: READY_MEDIA_B,
      owner_user_id: userB,
      purpose: 'job_photo',
      status: 'ready',
      object_key: `quarantine/${READY_MEDIA_B}/synthetic-token`,
      content_type: 'image/png',
      byte_size: '128',
      checksum_sha256: 'b'.repeat(64),
      ready_at: new Date(),
    })
    .execute();

  fixtures = {
    jobA,
    jobD,
    quoteA,
    quoteB,
    quoteC,
    quoteD,
    opportunityA,
    opportunityExpired,
    opportunityG,
    bookingF: bookingF.id,
    quoteH1,
    quoteH2,
  };

  quotes = new QuotesService(new QuotesRepository(temp.db), new AuditService(), temp.db);
  matching = new MatchingService(new MatchingRepository(temp.db), new RankingService(), temp.db);
  bookings = new BookingsService(new BookingsRepository(temp.db), new AuditService(), temp.db);
  media = new MediaService(
    new MediaRepository(temp.db),
    new InMemoryStorage(),
    new AuditService(),
    temp.db,
    () => new Date(),
  );
  jobs = new JobsService(
    new JobsRepository(temp.db),
    {} as unknown as CatalogService,
    new AuditService(),
    temp.db,
  );
}, 90_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('quotes IDOR against real rows', () => {
  it('hides a quote from a non-owner customer and from another worker', async () => {
    await expectRejected(quotes.getQuote(customer(IDS.customerB), fixtures.quoteA), {
      codes: ['FORBIDDEN'],
      statuses: [403],
    });
    await expectRejected(quotes.getQuote(worker(IDS.workerBUser), fixtures.quoteA), {
      codes: ['FORBIDDEN'],
      statuses: [403],
    });
    const own = await quotes.getQuote(customer(IDS.customerA), fixtures.quoteA);
    expect(own.id).toBe(fixtures.quoteA);
  });

  it('refuses listing another customer’s job quotes', async () => {
    await expectRejected(quotes.listJobQuotes(customer(IDS.customerB), fixtures.jobA, {}), {
      codes: ['FORBIDDEN'],
      statuses: [403],
    });
    const own = await quotes.listJobQuotes(customer(IDS.customerA), fixtures.jobA, {});
    expect(own.items.map((item) => item.id).sort()).toEqual(
      [fixtures.quoteA, fixtures.quoteB].sort(),
    );
  });

  it('refuses reject, withdraw and accept by the wrong actor', async () => {
    await expectRejected(
      quotes.rejectQuote(customer(IDS.customerA), fixtures.quoteC, {
        version: 2,
        reason: 'not mine',
      }),
      { codes: ['FORBIDDEN_ACTOR'], statuses: [403] },
    );
    await expectRejected(
      quotes.withdrawQuote(worker(IDS.workerAUser), fixtures.quoteC, { version: 2 }),
      { codes: ['FORBIDDEN_ACTOR'], statuses: [403] },
    );
    await expectRejected(quotes.acceptQuote(customer(IDS.customerA), fixtures.quoteC, { version: 2 }), {
      codes: ['FORBIDDEN_ACTOR'],
      statuses: [403],
    });
  });

  it('refuses accepting a quote whose stored total disagrees with its line items', async () => {
    await temp.db
      .updateTable('quotes')
      .set({ total_minor: '999999' })
      .where('id', '=', fixtures.quoteD)
      .execute();
    await expectRejected(quotes.acceptQuote(customer(IDS.customerA), fixtures.quoteD, { version: 2 }), {
      codes: ['INVALID_QUOTE_TOTAL'],
      statuses: [409],
    });
    expect(await countBookingsForJob(temp.db, fixtures.jobD)).toBe(0);
  });

  it('refuses accepting a quote whose currency does not match the job', async () => {
    await temp.db
      .updateTable('quotes')
      .set({ currency: 'USD' })
      .where('id', '=', fixtures.quoteC)
      .execute();
    await expectRejected(quotes.acceptQuote(customer(IDS.customerB), fixtures.quoteC, { version: 2 }), {
      codes: ['CURRENCY_MISMATCH'],
      statuses: [409],
    });
  });

  it('refuses a stale acceptance version', async () => {
    await expectRejected(quotes.acceptQuote(customer(IDS.customerA), fixtures.quoteA, { version: 99 }), {
      codes: ['STALE_VERSION'],
      statuses: [409],
    });
  });

  it('serializes two simultaneous acceptances to one accepted quote and one booking', async () => {
    const results = await Promise.allSettled([
      quotes.acceptQuote(customer(IDS.customerA), fixtures.quoteA, { version: 2 }),
      quotes.acceptQuote(customer(IDS.customerA), fixtures.quoteB, { version: 2 }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await countBookingsForJob(temp.db, fixtures.jobA)).toBe(1);

    const accepted = await temp.db
      .selectFrom('quotes')
      .select(['id', 'status'])
      .where('job_id', '=', fixtures.jobA)
      .execute();
    expect(accepted.filter((row) => row.status === 'accepted')).toHaveLength(1);
    expect(accepted.filter((row) => row.status === 'superseded')).toHaveLength(1);
  });
});

describe.skipIf(!databaseAvailable)('matching IDOR against real rows', () => {
  it('refuses accepting another worker’s opportunity', async () => {
    await expectRejected(
      matching.acceptOpportunity(worker(IDS.workerBUser), fixtures.opportunityA, { version: 1 }),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
  });

  it('refuses an expired opportunity and a stale version', async () => {
    await expectRejected(
      matching.acceptOpportunity(worker(IDS.workerAUser), fixtures.opportunityExpired, { version: 1 }),
      { codes: ['OPPORTUNITY_EXPIRED'], statuses: [409] },
    );
    await expectRejected(
      matching.acceptOpportunity(worker(IDS.workerAUser), fixtures.opportunityG, { version: 99 }),
      { codes: ['STALE_VERSION'], statuses: [409] },
    );
  });

  it('is idempotent for repeated accept and refuses a later decline', async () => {
    const accepted = await matching.acceptOpportunity(worker(IDS.workerAUser), fixtures.opportunityG, {
      version: 1,
    });
    const acceptedAgain = await matching.acceptOpportunity(worker(IDS.workerAUser), fixtures.opportunityG, {
      version: 1,
    });
    expect(acceptedAgain.acceptedAt).toBe(accepted.acceptedAt);

    const events = await temp.db
      .selectFrom('opportunity_events')
      .select('id')
      .where('opportunity_id', '=', fixtures.opportunityG)
      .execute();
    expect(events).toHaveLength(1);

    await expectRejected(
      matching.declineOpportunity(worker(IDS.workerAUser), fixtures.opportunityG, { version: 1 }),
      { codes: ['OPPORTUNITY_NOT_PENDING'], statuses: [409] },
    );
  });

  it('never returns an exact address or precise coordinates to a worker', async () => {
    const listed = await matching.listOpportunities(worker(IDS.workerAUser), { limit: 10 });
    const item = listed.items[0];
    const area = item?.job.approximateArea;
    if (!area) throw new Error('missing approximate area');
    expect(Math.round(area.latitude * 100) / 100).toBe(area.latitude);
    expect(Math.round(area.longitude * 100) / 100).toBe(area.longitude);
    const serialized = JSON.stringify(listed);
    expect(serialized).not.toContain('Secret Street');
    expect(serialized).not.toContain('SW1A');
    expect(serialized).not.toContain('address');
  });

  it('refuses a non-participant reading the job itself', async () => {
    await expectRejected(jobs.getJob(customer(IDS.customerB), fixtures.jobA), { statuses: [403] });
  });
});

describe.skipIf(!databaseAvailable)('booking history and constraints', () => {
  it('refuses editing or deleting append-only history', async () => {
    await expect(
      temp.db
        .updateTable('booking_status_history')
        .set({ to_status: 'completed' })
        .where('booking_id', '=', fixtures.bookingF)
        .execute(),
    ).rejects.toThrow();
    await expect(
      temp.db
        .deleteFrom('booking_status_history')
        .where('booking_id', '=', fixtures.bookingF)
        .execute(),
    ).rejects.toThrow();
    await expect(
      temp.db
        .updateTable('job_status_history')
        .set({ to_status: 'booked' })
        .where('job_id', '=', fixtures.jobA)
        .execute(),
    ).rejects.toThrow();
  });

  it('keeps one accepted quote per job at the database level', async () => {
    await temp.db
      .updateTable('quotes')
      .set({ status: 'accepted' })
      .where('id', '=', fixtures.quoteH1)
      .execute();
    await expect(
      temp.db
        .updateTable('quotes')
        .set({ status: 'accepted' })
        .where('id', '=', fixtures.quoteH2)
        .execute(),
    ).rejects.toThrow();
  });

  it('keeps one live booking per job at the database level', async () => {
    const jobF = await temp.db
      .selectFrom('bookings')
      .select('job_id')
      .where('id', '=', fixtures.bookingF)
      .executeTakeFirstOrThrow();
    const otherQuote = await createQuote(temp.db, jobF.job_id, IDS.workerProfileB, '2000');
    await expect(
      temp.db
        .insertInto('bookings')
        .values({
          job_id: jobF.job_id,
          quote_id: otherQuote,
          customer_id: IDS.customerA,
          worker_id: IDS.workerProfileB,
          status: 'pending_payment',
          scheduled_start: new Date(Date.now() + 86_400_000),
          scheduled_end: new Date(Date.now() + 90_000_000),
          currency: 'GBP',
          amount_minor: '2000',
        })
        .execute(),
    ).rejects.toThrow();
  });

  it('refuses a non-participant reading or transitioning a booking', async () => {
    await expectRejected(bookings.getBooking(customer(IDS.customerB), fixtures.bookingF), {
      statuses: [403],
    });
    await expectRejected(
      bookings.startBooking(worker(IDS.workerBUser), fixtures.bookingF, { version: 1 }),
      { statuses: [403] },
    );
  });
});

describe.skipIf(!databaseAvailable)('media ownership against real rows', () => {
  it('hides another owner’s asset from completion and download', async () => {
    await expectRejected(
      media.completeUpload(customer(IDS.customerB), IDS.mediaA, { version: 1 }),
      { codes: ['MEDIA_NOT_FOUND'], statuses: [404] },
    );
    await expectRejected(media.getDownload(customer(IDS.customerA), READY_MEDIA_B), {
      codes: ['MEDIA_NOT_FOUND'],
      statuses: [404],
    });
  });

  it('refuses attaching an asset to a job the actor does not own', async () => {
    await expectRejected(
      media.authorizeAttachment(customer(IDS.customerB), READY_MEDIA_B, {
        kind: 'job_photo',
        jobId: fixtures.jobA,
      }),
      { codes: ['FORBIDDEN'], statuses: [403] },
    );
  });
});
