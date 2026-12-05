import { describe, expect, it } from 'vitest';
import { AppError } from '@hs/backend/src/common/errors/app-error.js';
import { MAX_MESSAGE_BYTES } from '@hs/backend/src/reliability/sqs/envelope.js';

import { body, harness } from './support/harness.js';

describe('malformed, unknown and poison messages', () => {
  it('never executes an event type that has no handler', async () => {
    const { service, queue, inbox, calls } = harness();

    const message = queue.send(body('payments.capture', { aggregateType: 'payment', aggregateId: 'pay-1' }));
    const disposition = await service.handleMessage(message);

    expect(disposition).toBe('redrive');
    expect(inbox.calls).toBe(0);
    expect(calls).toEqual([]);
    expect(queue.deleted).toEqual([]);
    expect(service.health().stats.unknownEventType).toBe(1);
  });

  it.each([
    ['invalid json', '{"schemaVersion":1'],
    ['an array body', '[]'],
    ['an unsupported schema version', JSON.stringify({ schemaVersion: 9 })],
    ['a missing event id', JSON.stringify({ schemaVersion: 1, eventType: 'quotes.expire_due' })],
  ])('rejects %s without touching the inbox', async (_label, malformed) => {
    const { service, queue, inbox, logs } = harness();

    const message = queue.send(malformed);
    const disposition = await service.handleMessage(message);

    expect(disposition).toBe('redrive');
    expect(inbox.calls).toBe(0);
    expect(queue.deleted).toEqual([]);
    expect(service.health().stats.malformed).toBe(1);
    expect(logs.some((entry) => entry.event === 'sqs.message_redrive')).toBe(true);
  });

  it('refuses an oversized body before parsing it', async () => {
    const { service, queue, inbox } = harness();
    const oversized = 'x'.repeat(MAX_MESSAGE_BYTES + 1);

    const disposition = await service.handleMessage(queue.send(oversized));

    expect(disposition).toBe('redrive');
    expect(inbox.calls).toBe(0);
    expect(service.health().stats.malformed).toBe(1);
  });

  it('redrives a permanently failing event on every receive and never deletes it', async () => {
    const { service, queue, inbox, logs } = harness({
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            throw new AppError('STALE_VERSION', 'quote was already decided', 409);
          },
        ],
      ],
    });
    queue.maxReceiveCount = 5;
    queue.send(body('quotes.expire_due', { eventId: 'evt-poison' }));

    for (let receive = 1; receive <= 5; receive += 1) {
      const [message] = await queue.receive({ maxMessages: 1, waitSeconds: 0, visibilityTimeoutSeconds: 1 });
      expect(message?.receiveCount).toBe(receive);
      expect(await service.handleMessage(message!)).toBe('redrive');
      queue.expireVisibility();
    }

    // The sixth receive is where SQS applies the redrive policy.
    const afterRedrive = await queue.receive({ maxMessages: 1, waitSeconds: 0, visibilityTimeoutSeconds: 1 });

    expect(afterRedrive).toEqual([]);
    expect(queue.deadLetters).toHaveLength(1);
    expect(queue.deleted).toEqual([]);
    expect(inbox.calls).toBe(5);
    expect(logs.map((entry) => entry.event)).toContain('sqs.message_poison');
  });
});
