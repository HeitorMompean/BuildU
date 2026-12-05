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
  temp = await createTempDatabase('hs_r08c_visibility');
  inbox = realInbox(temp.db);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('visibility timeout races', () => {
  it('runs business work once when the same event is delivered concurrently', async () => {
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

    // One attempt owns the event; the other observes `in_flight` while the
    // claim is live, or `duplicate` if it arrived after the winner committed.
    expect(outcomes.filter((outcome) => outcome === 'deleted')).toHaveLength(1);
    expect(outcomes).toContain('deleted');
    expect(effects).toBe(1);
    expect(queue.deleted).toContain(left.receiptHandle);
    expect(new Set(queue.deleted).size).toBe(queue.deleted.length);
  });

  it('extends visibility while a slow handler is still running', async () => {
    let release: () => void = () => undefined;
    const { service, queue } = harness({
      inbox,
      options: { visibilityTimeoutSeconds: 2, heartbeat: true },
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          },
        ],
      ],
    });
    const message = queue.send(body('quotes.expire_due', { eventId: 'evt-slow' }));

    const pending = service.handleMessage(message);
    await new Promise((resolve) => setTimeout(resolve, 1_100));

    expect(queue.visibilityChanges).toContainEqual({
      receiptHandle: message.receiptHandle,
      timeoutSeconds: 2,
    });

    release();
    expect(await pending).toBe('deleted');
  });

  it('does not lose work when the delete acknowledgement fails', async () => {
    let effects = 0;
    const { service, queue } = harness({
      inbox,
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            effects += 1;
          },
        ],
      ],
    });
    const first = queue.send(body('quotes.expire_due', { eventId: 'evt-ack' }));
    queue.failDeletes = 1;

    const disposition = await service.handleMessage(first);
    expect(disposition).toBe('retry_scheduled');
    expect(queue.deleted).toEqual([]);

    // The work is durable: the redelivery is a duplicate and is acknowledged.
    const replay = queue.send(body('quotes.expire_due', { eventId: 'evt-ack' }));
    expect(await service.handleMessage(replay)).toBe('duplicate');
    expect(queue.deleted).toEqual([replay.receiptHandle]);
    expect(effects).toBe(1);
  });

  it('keeps a message available when the visibility change fails', async () => {
    const { service, queue, logs } = harness({
      inbox,
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            throw new Error('temporary database outage');
          },
        ],
      ],
    });
    const message = queue.send(body('quotes.expire_due', { eventId: 'evt-visibility' }));
    queue.failVisibilityChanges = 1;

    const disposition = await service.handleMessage(message);

    expect(disposition).toBe('retry_scheduled');
    expect(queue.deleted).toEqual([]);
    expect(logs.map((entry) => entry.event)).toContain('sqs.visibility_change_failed');
    queue.expireVisibility();
    expect(queue.liveCount).toBe(1);
  });
});
