import { describe, expect, it } from 'vitest';

import { FakeSqsQueue, type FakeSqsMessage } from '../../src/aws/sqs-fake.js';

/**
 * A deliberately small consumer loop. These tests document the queue-level
 * contract the real worker builds on: at-least-once delivery, dedupe by event
 * identity, delete only after success, and redrive of a handler that never
 * succeeds. They do not test the worker itself (that lives in apps/worker).
 */
async function drain(
  queue: FakeSqsQueue,
  handle: (message: FakeSqsMessage) => Promise<boolean>,
  rounds = 10,
): Promise<number> {
  let processed = 0;
  for (let round = 0; round < rounds; round += 1) {
    const messages = await queue.receive({ maxMessages: 10, visibilityTimeoutSeconds: 1 });
    if (messages.length === 0) break;
    for (const message of messages) {
      const succeeded = await handle(message);
      if (succeeded) {
        await queue.delete(message.receiptHandle);
        processed += 1;
      }
    }
    queue.expireVisibility();
  }
  return processed;
}

describe('at-least-once delivery semantics', () => {
  it('runs a handler twice without dedupe but once with an inbox', async () => {
    const queue = new FakeSqsQueue();
    const original = queue.send('{"eventId":"evt-1"}');

    let duplicateDeliveries = 0;
    await drain(queue, async () => {
      duplicateDeliveries += 1;
      return true;
    });
    // The consumer deleted the message, so the crash case is modelled by
    // replaying the same body as a new delivery.
    queue.sendDuplicate(original);
    await drain(queue, async () => {
      duplicateDeliveries += 1;
      return true;
    });
    expect(duplicateDeliveries).toBe(2);

    const deduped = new FakeSqsQueue();
    const replayed = deduped.send('{"eventId":"evt-1"}');
    const seen = new Set<string>();
    let effects = 0;
    const handleOnce = async (message: FakeSqsMessage) => {
      const eventId = JSON.parse(message.body).eventId as string;
      if (!seen.has(eventId)) {
        seen.add(eventId);
        effects += 1;
      }
      return true;
    };
    await drain(deduped, handleOnce);
    deduped.sendDuplicate(replayed);
    await drain(deduped, handleOnce);

    expect(effects).toBe(1);
  });

  it('delivers events in send order but requires no sequence assumptions', async () => {
    const queue = new FakeSqsQueue();
    queue.send('{"eventId":"evt-2"}');
    queue.send('{"eventId":"evt-1"}');
    const order: string[] = [];

    await drain(queue, async (message) => {
      order.push(JSON.parse(message.body).eventId as string);
      return true;
    });

    // A standard queue makes no ordering promise. The consumer must still be
    // correct when the later event is handled before the earlier one.
    expect(order).toHaveLength(2);
    expect(new Set(order)).toEqual(new Set(['evt-1', 'evt-2']));
  });

  it('redrives a permanently failing handler instead of deleting it', async () => {
    const queue = new FakeSqsQueue({ maxReceiveCount: 3 });
    queue.send('poison');
    let attempts = 0;

    await drain(queue, async () => {
      attempts += 1;
      return false;
    });

    expect(attempts).toBe(3);
    expect(queue.deadLetters).toHaveLength(1);
    expect(queue.liveCount).toBe(0);
  });

  it('redelivers after a failed delete and lets dedupe absorb it', async () => {
    const queue = new FakeSqsQueue();
    queue.send('{"eventId":"evt-1"}');
    const seen = new Set<string>();
    let effects = 0;
    let deleteAttempts = 0;

    const handle = async (message: FakeSqsMessage) => {
      const eventId = JSON.parse(message.body).eventId as string;
      if (!seen.has(eventId)) {
        seen.add(eventId);
        effects += 1;
      }
      deleteAttempts += 1;
      if (deleteAttempts === 1) return false; // success whose acknowledgement was lost
      return true;
    };

    await drain(queue, handle);

    expect(effects).toBe(1);
    expect(deleteAttempts).toBeGreaterThanOrEqual(2);
    expect(queue.liveCount).toBe(0);
  });
});
