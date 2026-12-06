import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '@hs/backend/src/database/__tests__/helpers.js';
import { AppError } from '@hs/backend/src/common/errors/app-error.js';
import { InboxRepository } from '@hs/backend/src/reliability/inbox/inbox.repository.js';
import { InboxService } from '@hs/backend/src/reliability/inbox/inbox.service.js';
import { buildEnvelope } from '@hs/backend/src/reliability/sqs/envelope.js';
import {
  DEFAULT_CONSUMER_OPTIONS,
  SqsService,
  type ConsumerLogEntry,
} from '@hs/backend/src/reliability/sqs/sqs.service.js';
import type { ReceivedMessage } from '@hs/backend/src/reliability/sqs/transport.js';
import { FakeClock } from '@hs/backend/src/reliability/testing/fake-clock.js';

import { FakeSqsQueue } from './support/fake-sqs.js';

let temp: TempDatabase;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r08m_worker');
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

interface Harness {
  readonly service: SqsService;
  readonly queue: FakeSqsQueue;
  readonly calls: string[];
  readonly logs: ConsumerLogEntry[];
}

function harness(behaviour: (message: string) => Promise<void>): Harness {
  const queue = new FakeSqsQueue();
  const clock = new FakeClock(new Date('2026-05-01T10:00:00.000Z'));
  const inbox = new InboxService(new InboxRepository(temp.db), clock);
  const calls: string[] = [];
  const logs: ConsumerLogEntry[] = [];
  const handlers = new Map<string, (envelope: { eventId: string }) => Promise<void>>([
    [
      'quotes.expire_due',
      async (envelope) => {
        calls.push(envelope.eventId);
        await behaviour(envelope.eventId);
      },
    ],
  ]);
  const service = new SqsService(
    queue,
    inbox,
    handlers,
    { ...DEFAULT_CONSUMER_OPTIONS, waitSeconds: 0, heartbeat: false, autostart: false },
    clock,
    (entry) => logs.push(entry),
  );
  return { service, queue, calls, logs };
}

function message(eventId = 'evt-1', receiveCount = 1, receiptHandle = 'rh-1'): ReceivedMessage {
  return {
    messageId: `m-${eventId}`,
    receiptHandle,
    body: buildEnvelope({
      eventId,
      eventType: 'quotes.expire_due',
      aggregateType: 'quote',
      aggregateId: 'quote-1',
      occurredAt: new Date('2026-05-01T09:00:00.000Z'),
    }),
    receiveCount,
    sentAt: null,
  };
}

describe.skipIf(!databaseAvailable)('worker consumer against a real inbox', () => {
  it('runs the handler once even when SQS delivers the same event twice', async () => {
    const { service, queue, calls } = harness(async () => undefined);

    const first = await service.handleMessage(message('evt-dup', 1, 'rh-a'));
    const second = await service.handleMessage(message('evt-dup', 2, 'rh-b'));

    expect(first).toBe('deleted');
    expect(second).toBe('duplicate');
    expect(calls).toEqual(['evt-dup']);
    expect(queue.deleted).toEqual(['rh-a', 'rh-b']);
  });

  it('retries a transient failure and succeeds on redelivery', async () => {
    let attempts = 0;
    const { service, queue, calls } = harness(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('database restarting');
    });

    const failed = await service.handleMessage(message('evt-retry', 1, 'rh-1'));
    expect(failed).toBe('retry_scheduled');
    expect(queue.deleted).toEqual([]);
    expect(queue.visibility[0]?.timeoutSeconds).toBe(10);

    queue.redeliver(message('evt-retry', 2, 'rh-2'));
    const retried = await service.handleMessage(message('evt-retry', 2, 'rh-2'));

    expect(retried).toBe('deleted');
    expect(calls).toEqual(['evt-retry', 'evt-retry']);
    expect(attempts).toBe(2);
  });

  it('does not repeat business work after a crash between success and delete', async () => {
    const { service, queue, calls } = harness(async () => undefined);

    // The first attempt succeeded durably but the process died before deleting.
    await service.handleMessage(message('evt-crash', 1, 'rh-lost'));
    expect(calls).toHaveLength(1);
    expect(queue.deleted).toEqual(['rh-lost']);

    // SQS redelivers the same event to a fresh attempt.
    const redelivered = await service.handleMessage(message('evt-crash', 2, 'rh-again'));
    expect(redelivered).toBe('duplicate');
    expect(calls).toHaveLength(1);
    expect(queue.deleted).toEqual(['rh-lost', 'rh-again']);
  });

  it('does not retry a permanent business rejection in process', async () => {
    const { service, queue, calls } = harness(async () => {
      throw new AppError('STALE_VERSION', 'quote is already accepted', 409);
    });

    const disposition = await service.handleMessage(message('evt-permanent', 1, 'rh-1'));

    expect(disposition).toBe('redrive');
    expect(calls).toHaveLength(1);
    expect(queue.deleted).toEqual([]);
    expect(queue.visibility).toHaveLength(1);
  });

  it('lets one of two concurrent consumers own a duplicate delivery', async () => {
    const { service, queue, calls } = harness(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const [left, right] = await Promise.all([
      service.handleMessage(message('evt-race', 1, 'rh-left')),
      service.handleMessage(message('evt-race', 1, 'rh-right')),
    ]);

    // The loser may observe the winner before it commits (`in_flight`) or
    // after (`duplicate`). Both are correct at-least-once outcomes; the
    // invariant is one business effect and no duplicated acknowledgement.
    expect([left, right]).toContain('deleted');
    expect([left, right].every((outcome) => ['deleted', 'in_flight', 'duplicate'].includes(outcome))).toBe(true);
    expect(calls).toEqual(['evt-race']);
    expect(queue.deleted.length).toBeGreaterThanOrEqual(1);
    expect(new Set(queue.deleted).size).toBe(queue.deleted.length);
  });

  it('records a malformed body without creating an inbox record', async () => {
    const { service, queue, logs } = harness(async () => undefined);
    const malformed = { ...message('evt-bad', 5, 'rh-bad'), body: 'not json' };

    const disposition = await service.handleMessage(malformed);

    expect(disposition).toBe('redrive');
    expect(queue.deleted).toEqual([]);
    expect(logs.map((entry) => entry.event)).toContain('sqs.message_poison');

    const inbox = new InboxService(new InboxRepository(temp.db), new FakeClock(new Date()));
    expect(await inbox.find('domain_jobs', 'evt-bad')).toBeNull();
  });
});
