import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTempDatabase, databaseAvailable, seedBase, seedJob, type SeededBase, type TempDatabase } from './helpers.js';

let temp: TempDatabase;
let base: SeededBase;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_con');
  base = await seedBase(temp.db);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

async function quote(jobId: string, workerId: string, total = '15000') {
  return temp.db
    .insertInto('quotes')
    .values({
      job_id: jobId,
      worker_id: workerId,
      status: 'submitted',
      currency: 'USD',
      total_minor: total,
      expires_at: new Date(Date.now() + 86_400_000),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
}

describe.skipIf(!databaseAvailable)('database constraints', () => {
  it('rejects non-positive quote totals and malformed currency', async () => {
    const jobId = await seedJob(temp.db, base);
    await expect(quote(jobId, base.workerId, '-1')).rejects.toThrow(/total_minor/);
    await expect(
      temp.db
        .insertInto('quotes')
        .values({
          job_id: jobId,
          worker_id: base.workerId,
          status: 'submitted',
          currency: 'usd',
          total_minor: '1000',
          expires_at: new Date(Date.now() + 86_400_000),
        })
        .execute(),
    ).rejects.toThrow(/currency/);
  });

  it('rejects invalid state values', async () => {
    const jobId = await seedJob(temp.db, base);
    await expect(
      sql`UPDATE jobs SET status = 'teleported' WHERE id = ${jobId}`.execute(temp.db),
    ).rejects.toThrow(/jobs_status_check|check constraint/);
  });

  it('rejects a second accepted quote on one job', async () => {
    const jobId = await seedJob(temp.db, base);
    const secondWorkerUser = await temp.db
      .insertInto('users')
      .values({ cognito_sub: `second-${Date.now()}`, email: 'second@example.test' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const secondWorker = await temp.db
      .insertInto('worker_profiles')
      .values({ user_id: secondWorkerUser.id })
      .returning('id')
      .executeTakeFirstOrThrow();

    const first = await quote(jobId, base.workerId);
    const other = await quote(jobId, secondWorker.id);
    await temp.db.updateTable('quotes').set({ status: 'accepted' }).where('id', '=', first.id).execute();
    await expect(
      temp.db.updateTable('quotes').set({ status: 'accepted' }).where('id', '=', other.id).execute(),
    ).rejects.toThrow(/quotes_one_accepted_per_job|duplicate key/);
  });

  it('rejects duplicate reviews and self reviews', async () => {
    const jobId = await seedJob(temp.db, base);
    const q = await quote(jobId, base.workerId);
    const booking = await temp.db
      .insertInto('bookings')
      .values({
        job_id: jobId,
        quote_id: q.id,
        customer_id: base.customerId,
        worker_id: base.workerId,
        status: 'completed',
        scheduled_start: new Date(Date.now() - 7_200_000),
        scheduled_end: new Date(Date.now() - 3_600_000),
        currency: 'USD',
        amount_minor: '15000',
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    const review = {
      booking_id: booking.id,
      reviewer_user_id: base.customerId,
      reviewee_user_id: base.workerUserId,
      rating: 5,
    };
    await temp.db.insertInto('reviews').values(review).execute();
    await expect(temp.db.insertInto('reviews').values(review).execute()).rejects.toThrow(
      /duplicate key|reviews_booking_id/,
    );
    await expect(
      temp.db
        .insertInto('reviews')
        .values({ ...review, reviewee_user_id: base.customerId })
        .execute(),
    ).rejects.toThrow(/reviews_not_self/);
  });

  it('rejects refunds that exceed the payment amount', async () => {
    const jobId = await seedJob(temp.db, base);
    const q = await quote(jobId, base.workerId);
    const booking = await temp.db
      .insertInto('bookings')
      .values({
        job_id: jobId,
        quote_id: q.id,
        customer_id: base.customerId,
        worker_id: base.workerId,
        scheduled_start: new Date(Date.now() + 86_400_000),
        scheduled_end: new Date(Date.now() + 90_000_000),
        currency: 'USD',
        amount_minor: '15000',
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    await expect(
      temp.db
        .insertInto('payment_intents')
        .values({
          booking_id: booking.id,
          amount_minor: '15000',
          currency: 'USD',
          status: 'paid',
          refunded_minor: '15001',
        })
        .execute(),
    ).rejects.toThrow(/payment_intents_refund_within_amount/);
  });

  it('rejects line items whose total does not match quantity × unit price', async () => {
    const jobId = await seedJob(temp.db, base);
    const q = await quote(jobId, base.workerId);
    await expect(
      temp.db
        .insertInto('quote_line_items')
        .values({
          quote_id: q.id,
          description: 'Fence panels',
          quantity: 10,
          unit_amount_minor: '1500',
          amount_minor: '15001',
        })
        .execute(),
    ).rejects.toThrow(/quote_line_items_amount_matches/);
  });
});
