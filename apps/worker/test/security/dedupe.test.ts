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
  temp = await createTempDatabase('hs_r08c_dedupe');
  inbox = realInbox(temp.db);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('duplicate and out-of-order delivery', () => {
  it('applies an event once when SQS delivers it twice', async () => {
    const { service, queue, calls } = harness({ inbox });

    const first = queue.send(body('quotes.expire_due', { eventId: 'evt-dup' }));
    const second = queue.send(body('quotes.expire_due', { eventId: 'evt-dup' }));

    expect(await service.handleMessage(first)).toBe('deleted');
    expect(await service.handleMessage(second)).toBe('duplicate');

    expect(calls).toEqual(['evt-dup']);
    expect(queue.deleted).toEqual([first.receiptHandle, second.receiptHandle]);
  });

  it('absorbs repeated redeliveries of the same identity', async () => {
    const { service, queue, calls } = harness({ inbox });
    const original = queue.send(body('quotes.expire_due', { eventId: 'evt-replay' }));

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const message = attempt === 0 ? original : queue.send(body('quotes.expire_due', { eventId: 'evt-replay' }));
      expect(await service.handleMessage(message)).toMatch(/deleted|duplicate/);
    }

    expect(calls).toEqual(['evt-replay']);
  });

  it('handles events that arrive in the wrong order', async () => {
    const { service, queue, calls } = harness({ inbox });

    const later = queue.send(body('quotes.expire_due', { eventId: 'evt-2', occurredAt: new Date('2026-06-01T11:00:00.000Z') }));
    const earlier = queue.send(body('quotes.expire_due', { eventId: 'evt-1', occurredAt: new Date('2026-06-01T10:00:00.000Z') }));

    expect(await service.handleMessage(later)).toBe('deleted');
    expect(await service.handleMessage(earlier)).toBe('deleted');

    expect(calls).toEqual(['evt-2', 'evt-1']);
  });

  it('lets exactly one of two concurrent consumers own a duplicate', async () => {
    let effects = 0;
    const { service, queue } = harness({
      inbox,
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            await new Promise((resolve) => setTimeout(resolve, 25));
            effects += 1;
          },
        ],
      ],
    });

    const left = queue.send(body('quotes.expire_due', { eventId: 'evt-race' }));
    const right = queue.send(body('quotes.expire_due', { eventId: 'evt-race' }));

    const outcomes = await Promise.all([service.handleMessage(left), service.handleMessage(right)]);

    // The loser either observes a live claim (`in_flight`) or arrives after the
    // winner committed (`duplicate`). Both are correct at-least-once outcomes.
    expect(outcomes.filter((outcome) => outcome === 'deleted')).toHaveLength(1);
    expect(outcomes.every((outcome) => ['deleted', 'in_flight', 'duplicate'].includes(outcome))).toBe(
      true,
    );
    expect(effects).toBe(1);
    expect(new Set(queue.deleted).size).toBe(queue.deleted.length);
  });
});
