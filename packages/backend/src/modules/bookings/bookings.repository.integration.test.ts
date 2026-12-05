import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { customerPrincipal, systemPrincipal, workerPrincipal } from '@hs/domain/src/index.js';
import {
  createTempDatabase,
  databaseAvailable,
  seedBase,
  type SeededBase,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { AuditService } from '../audit/audit.service.js';
import { BookingsRepository } from './bookings.repository.js';
import { BookingsService } from './bookings.service.js';

let temp: TempDatabase;
let base: SeededBase;
let service: BookingsService;

interface BookingFixture {
  bookingId: string;
  jobId: string;
  workerUserId: string;
  status: 'pending_payment' | 'scheduled' | 'in_progress';
  version: number;
}

async function seedBooking(
  options: {
    status?: BookingFixture['status'];
    schedule?: 'future' | 'past';
  } = {},
): Promise<BookingFixture> {
  const unique = Math.random().toString(36).slice(2, 8);
  const status = options.status ?? 'scheduled';
  const workerUser = await temp.db
    .insertInto('users')
    .values({ cognito_sub: `booking-${unique}`, email: `booking-${unique}@example.test` })
    .returning('id')
    .executeTakeFirstOrThrow();
  const worker = await temp.db
    .insertInto('worker_profiles')
    .values({
      user_id: workerUser.id,
      display_name: `Worker ${unique}`,
      verification_status: 'verified',
    })
    .returning('id')
    .executeTakeFirstOrThrow();

  const schedule =
    options.schedule === 'past'
      ? sql`now() - interval '2 hours', now() - interval '1 hour'`
      : sql`now() + interval '1 day', now() + interval '1 day 2 hours'`;

  const job = await sql<{ id: string }>`
    INSERT INTO jobs (
      customer_id, service_id, status, description, location, address_line,
      schedule_start, schedule_end, currency, budget_minor
    )
    VALUES (
      ${base.customerId}, ${base.serviceId}, 'booked',
      'Fix sink\n\nMy sink leaks badly under the cabinet.',
      ST_SetSRID(ST_MakePoint(-0.1278, 51.5074), 4326)::geography,
      '1 Test Street\nFlat 2\nLondon\nSW1A 1AA',
      ${schedule}, 'GBP', 15000
    )
    RETURNING id
  `.execute(temp.db);
  const jobId = job.rows[0]!.id;

  const quote = await sql<{ id: string }>`
    INSERT INTO quotes (job_id, worker_id, status, currency, total_minor, expires_at, submitted_at)
    VALUES (
      ${jobId}, ${worker.id}, 'accepted', 'GBP', 195000,
      now() + interval '1 day', now()
    )
    RETURNING id
  `.execute(temp.db);
  const quoteId = quote.rows[0]!.id;
  await sql`
    INSERT INTO quote_line_items (quote_id, description, quantity, unit_amount_minor, amount_minor)
    VALUES (${quoteId}, 'Labour', 1, 195000, 195000)
  `.execute(temp.db);

  const booking = await sql<{ id: string; version: number }>`
    INSERT INTO bookings (
      job_id, quote_id, customer_id, worker_id, status,
      scheduled_start, scheduled_end, currency, amount_minor
    )
    VALUES (
      ${jobId}, ${quoteId}, ${base.customerId}, ${worker.id}, ${status},
      ${schedule}, 'GBP', 195000
    )
    RETURNING id, version
  `.execute(temp.db);

  if (status === 'scheduled') {
    await sql`
      INSERT INTO booking_status_history (booking_id, from_status, to_status, reason)
      VALUES (${booking.rows[0]!.id}, 'pending_payment', 'scheduled', 'fixture')
    `.execute(temp.db);
  }

  return {
    bookingId: booking.rows[0]!.id,
    jobId,
    workerUserId: workerUser.id,
    status,
    version: booking.rows[0]!.version,
  };
}

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r06_bookings');
  base = await seedBase(temp.db);
  service = new BookingsService(new BookingsRepository(temp.db), new AuditService(), temp.db);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('BookingsService (PostGIS)', () => {
  it('lists bookings only for the customer and assigned worker', async () => {
    const fixture = await seedBooking();

    const customerPage = await service.listBookings(
      customerPrincipal(base.customerId as never),
      {},
    );
    expect(customerPage.items.map((item) => item.id)).toContain(fixture.bookingId);

    const workerPage = await service.listBookings(
      workerPrincipal(fixture.workerUserId as never),
      {},
    );
    expect(workerPage.items.map((item) => item.id)).toContain(fixture.bookingId);

    const otherPage = await service.listBookings(
      workerPrincipal(base.workerUserId as never),
      {},
    );
    expect(otherPage.items.map((item) => item.id)).not.toContain(fixture.bookingId);
  }, 30_000);

  it('enforces the payment seam: pending_payment cannot start or be scheduled by a customer', async () => {
    const fixture = await seedBooking({ status: 'pending_payment' });

    await expect(
      service.startBooking(workerPrincipal(fixture.workerUserId as never), fixture.bookingId, {
        version: fixture.version,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });

    await expect(
      service.scheduleAfterPayment(
        customerPrincipal(base.customerId as never),
        fixture.bookingId,
        fixture.version,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const scheduled = await service.scheduleAfterPayment(
      systemPrincipal('payment-confirmation'),
      fixture.bookingId,
      fixture.version,
    );
    expect(scheduled.status).toBe('scheduled');

    const history = await service.history(
      customerPrincipal(base.customerId as never),
      fixture.bookingId,
    );
    expect(history.map((entry) => entry.toStatus)).toEqual(['scheduled']);
  }, 30_000);

  it('starts and completes a past-scheduled booking with history', async () => {
    const fixture = await seedBooking({ status: 'scheduled', schedule: 'past' });
    const worker = workerPrincipal(fixture.workerUserId as never);

    const started = await service.startBooking(worker, fixture.bookingId, {
      version: fixture.version,
    });
    expect(started.status).toBe('in_progress');
    expect(started.startedAt).not.toBeNull();

    const completed = await service.completeBooking(worker, fixture.bookingId, {
      version: started.version,
      note: 'all done',
    });
    expect(completed.status).toBe('completed');
    expect(completed.completedAt).not.toBeNull();
    expect(completed.disputeEligible).toBe(true);

    const history = await service.history(worker, fixture.bookingId);
    expect(history.map((entry) => entry.toStatus)).toEqual([
      'scheduled',
      'in_progress',
      'completed',
    ]);
    expect(history.at(-1)?.reason).toBe('all done');
  }, 30_000);

  it('cancels as the customer and refuses a worker cancellation', async () => {
    const fixture = await seedBooking();

    await expect(
      service.cancelBooking(
        workerPrincipal(fixture.workerUserId as never),
        fixture.bookingId,
        { version: fixture.version, reason: 'cannot attend' },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR' });

    const cancelled = await service.cancelBooking(
      customerPrincipal(base.customerId as never),
      fixture.bookingId,
      { version: fixture.version, reason: 'changed plans' },
    );
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelledAt).not.toBeNull();

    const row = await temp.db
      .selectFrom('bookings')
      .select(['status'])
      .where('id', '=', fixture.bookingId)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('cancelled');
  }, 30_000);

  it('rejects stale versions and invalid transitions', async () => {
    const fixture = await seedBooking();
    await expect(
      service.startBooking(
        workerPrincipal(fixture.workerUserId as never),
        fixture.bookingId,
        { version: fixture.version + 10 },
      ),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' });

    await service.cancelBooking(customerPrincipal(base.customerId as never), fixture.bookingId, {
      version: fixture.version,
      reason: 'changed plans',
    });
    await expect(
      service.startBooking(
        workerPrincipal(fixture.workerUserId as never),
        fixture.bookingId,
        { version: fixture.version + 1 },
      ),
    ).rejects.toMatchObject({ code: 'TERMINAL_STATE' });
  }, 30_000);
});
