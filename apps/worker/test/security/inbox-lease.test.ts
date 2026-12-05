import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '@hs/backend/src/database/__tests__/helpers.js';
import type { InboxService } from '@hs/backend/src/reliability/inbox/inbox.service.js';

import { body, harness, realInbox } from './support/harness.js';

let temp: TempDatabase;
let inbox: InboxService;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r08c_inbox');
  inbox = realInbox(temp.db);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('inbox claim lifecycle', () => {
  /**
   * Defect R08-C-01 (owner: R07-G / DB lease).
   *
   * `inbox_messages` has no claim lease. `InboxRepository.claim` reports
   * `in_flight` for any row whose status is `processing`, and only
   * `markProcessed`/`markFailed` move it on. A worker that dies inside a
   * handler therefore leaves the row `processing` forever: every redelivery is
   * ignored, SQS exhausts `maxReceiveCount`, and redriving the DLQ message
   * still cannot process it. The desired behavior is a stale claim being
   * reclaimed after a bounded lease, so the event can be retried.
   *
   * This expectation is intentionally failing (`it.fails`) so the gap stays
   * visible without breaking CI. Remove `.fails` when the lease lands.
   */
  it.fails('reclaims a stale processing claim left by a crashed worker', async () => {
    const staleAt = new Date('2026-06-01T08:00:00.000Z');
    await temp.db
      .insertInto('inbox_messages')
      .values({
        consumer: 'domain_jobs',
        message_key: 'evt-stale',
        status: 'processing',
        attempts: 1,
        first_seen_at: staleAt,
      })
      .execute();

    const { service, queue } = harness({ inbox });
    const message = queue.send(body('quotes.expire_due', { eventId: 'evt-stale' }), {
      receiveCount: 2,
    });

    const disposition = await service.handleMessage(message);

    expect(disposition).toBe('deleted');
  });

  it('starts that stale row as processing, which is why the defect hides', async () => {
    const row = await inbox.find('domain_jobs', 'evt-stale');
    expect(row?.status).toBe('processing');
    expect(row?.attempts).toBe(1);
  });
});
