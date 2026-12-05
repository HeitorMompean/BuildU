import { describe, expect, it } from 'vitest';

import { FakeSqsQueue } from '../../src/aws/sqs-fake.js';

describe('fake SQS queue', () => {
  it('delivers a message once and then hides it for the visibility timeout', async () => {
    const queue = new FakeSqsQueue();
    queue.send('{"eventId":"evt-1"}');

    const first = await queue.receive({ maxMessages: 1, visibilityTimeoutSeconds: 30 });
    expect(first).toHaveLength(1);
    expect(first[0]?.receiveCount).toBe(1);

    const hidden = await queue.receive({ maxMessages: 1, visibilityTimeoutSeconds: 30 });
    expect(hidden).toEqual([]);

    queue.expireVisibility();
    const again = await queue.receive({ maxMessages: 1, visibilityTimeoutSeconds: 30 });
    expect(again[0]?.receiveCount).toBe(2);
    expect(again[0]?.body).toBe(first[0]?.body);
  });

  it('deletes by receipt handle and ignores an unknown handle', async () => {
    const queue = new FakeSqsQueue();
    queue.send('a');

    const [message] = await queue.receive({ maxMessages: 1 });
    await queue.delete(message!.receiptHandle);
    await queue.delete(message!.receiptHandle);

    expect(queue.liveCount).toBe(0);
    expect(queue.events.filter((event) => event.kind === 'deleted')).toHaveLength(1);
  });

  it('redrives to the dead-letter queue after maxReceiveCount', async () => {
    const queue = new FakeSqsQueue({ maxReceiveCount: 2 });
    queue.send('poison');

    await queue.receive({ maxMessages: 1 });
    queue.expireVisibility();
    await queue.receive({ maxMessages: 1 });
    const none = await queue.receive({ maxMessages: 1 });

    expect(none).toEqual([]);
    expect(queue.liveCount).toBe(0);
    expect(queue.deadLetters).toHaveLength(1);
    expect(queue.deadLetters[0]?.receiveCount).toBe(2);
    expect(queue.events.map((event) => event.kind)).toContain('redriven');
  });

  it('keeps duplicate bodies as independent deliveries', async () => {
    const queue = new FakeSqsQueue();
    const first = queue.send('same-body', { messageId: 'msg-1' });
    queue.sendDuplicate(first);

    const batch = await queue.receive({ maxMessages: 10 });
    expect(batch).toHaveLength(2);
    expect(new Set(batch.map((message) => message.receiptHandle)).size).toBe(2);
  });

  it('long-polls until aborted and then returns nothing', async () => {
    const queue = new FakeSqsQueue({ pollStepMs: 1 });
    const controller = new AbortController();

    const started = Date.now();
    const pending = queue.receive({
      maxMessages: 1,
      waitSeconds: 5,
      visibilityTimeoutSeconds: 30,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 20);

    await expect(pending).resolves.toEqual([]);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('long-polls and picks up a message sent while waiting', async () => {
    const queue = new FakeSqsQueue({ pollStepMs: 2 });

    const pending = queue.receive({ maxMessages: 1, waitSeconds: 2 });
    setTimeout(() => queue.send('late'), 10);

    const batch = await pending;
    expect(batch).toHaveLength(1);
    expect(batch[0]?.body).toBe('late');
  });

  it('reports visibility changes as events', async () => {
    const queue = new FakeSqsQueue();
    queue.send('a');
    const [message] = await queue.receive({ maxMessages: 1 });

    await queue.changeVisibility({ receiptHandle: message!.receiptHandle, timeoutSeconds: 10 });

    expect(queue.events).toContainEqual({
      kind: 'visibility_changed',
      messageId: message!.messageId,
      timeoutSeconds: 10,
    });
  });
});
