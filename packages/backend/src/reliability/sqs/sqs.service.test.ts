import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../common/errors/app-error.js';
import { FakeClock } from '../testing/fake-clock.js';
import type { DeliveryOutcome } from '../inbox/inbox.service.js';
import { buildEnvelope } from './envelope.js';
import type { JobEventEnvelope } from './envelope.js';
import {
  DEFAULT_CONSUMER_OPTIONS,
  SqsService,
  type ConsumerLogEntry,
  type InboxDeliverer,
} from './sqs.service.js';
import type {
  ChangeVisibilityRequest,
  ReceiveRequest,
  ReceivedMessage,
  SqsQueueTransport,
} from './transport.js';

type Options = typeof DEFAULT_CONSUMER_OPTIONS;

/** In-memory stand-in for SQS: records acknowledgements and visibility changes. */
class FakeTransport implements SqsQueueTransport {
  readonly receiveCalls: ReceiveRequest[] = [];
  readonly deleted: string[] = [];
  readonly visibility: ChangeVisibilityRequest[] = [];
  readonly queue: ReceivedMessage[] = [];
  failReceives = 0;
  blockOnReceive = false;

  async receive(request: ReceiveRequest): Promise<readonly ReceivedMessage[]> {
    this.receiveCalls.push(request);
    if (this.failReceives > 0) {
      this.failReceives -= 1;
      throw new Error('socket hang up');
    }
    if (this.blockOnReceive) {
      await new Promise<void>((resolve) => {
        if (request.signal?.aborted) {
          resolve();
          return;
        }
        request.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      return [];
    }
    return this.queue.splice(0, request.maxMessages);
  }

  async delete(receiptHandle: string): Promise<void> {
    this.deleted.push(receiptHandle);
  }

  async changeVisibility(request: ChangeVisibilityRequest): Promise<void> {
    this.visibility.push(request);
  }
}

class FakeInbox implements InboxDeliverer {
  readonly processed = new Set<string>();
  readonly inFlight = new Set<string>();
  calls = 0;

  async deliver(input: {
    readonly consumer: string;
    readonly messageKey: string;
    readonly handler: () => Promise<void>;
  }): Promise<DeliveryOutcome> {
    if (this.processed.has(input.messageKey)) {
      return { status: 'duplicate', processedAt: new Date('2026-01-01T00:00:00.000Z') };
    }
    if (this.inFlight.has(input.messageKey)) return { status: 'in_flight' };
    this.inFlight.add(input.messageKey);
    this.calls += 1;
    try {
      await input.handler();
      this.inFlight.delete(input.messageKey);
      this.processed.add(input.messageKey);
      return { status: 'processed', attempts: 1 };
    } catch (error) {
      this.inFlight.delete(input.messageKey);
      throw error;
    }
  }
}

function message(overrides: Partial<ReceivedMessage> = {}): ReceivedMessage {
  return {
    messageId: 'm-1',
    receiptHandle: 'rh-1',
    body: buildEnvelope({
      eventId: 'evt-1',
      eventType: 'quotes.expire_due',
      aggregateType: 'quote',
      aggregateId: 'quote-1',
      occurredAt: new Date('2026-04-01T00:00:00.000Z'),
    }),
    receiveCount: 1,
    sentAt: null,
    ...overrides,
  };
}

function build(options: Partial<Options> = {}, logs: ConsumerLogEntry[] = []) {
  const transport = new FakeTransport();
  const inbox = new FakeInbox();
  const clock = new FakeClock(new Date('2026-04-01T10:00:00.000Z'));
  const handlers = new Map<string, (envelope: JobEventEnvelope) => Promise<void>>([
    ['quotes.expire_due', async () => undefined],
  ]);
  const service = new SqsService(
    transport,
    inbox,
    handlers,
    { ...DEFAULT_CONSUMER_OPTIONS, waitSeconds: 0, autostart: false, ...options },
    clock,
    (entry) => logs.push(entry),
  );
  return { service, transport, inbox, clock, handlers };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('sqs consumer', () => {
  it('runs the handler, records success and deletes only afterwards', async () => {
    const { service, transport } = build();

    const handled = await service.handleMessage(message({ messageId: 'm-2', receiptHandle: 'rh-2' }));

    expect(handled).toBe('deleted');
    expect(transport.deleted).toEqual(['rh-2']);
    expect(transport.visibility).toEqual([]);
    expect(service.health().stats.processed).toBe(1);
  });

  it('deletes a duplicate delivery without running the handler again', async () => {
    const { service, transport, inbox } = build();
    inbox.processed.add('evt-1');

    const handled = await service.handleMessage(message());

    expect(handled).toBe('duplicate');
    expect(inbox.calls).toBe(0);
    expect(transport.deleted).toEqual(['rh-1']);
  });

  it('leaves a concurrent delivery to the attempt that owns it', async () => {
    const { service, transport, inbox } = build();
    inbox.inFlight.add('evt-1');

    const handled = await service.handleMessage(message());

    expect(handled).toBe('in_flight');
    expect(transport.deleted).toEqual([]);
    expect(transport.visibility).toEqual([]);
    expect(service.health().stats.inFlightSkipped).toBe(1);
  });

  it('hides a transient failure for a backoff instead of deleting it', async () => {
    const { service, transport, handlers } = build();
    handlers.set('quotes.expire_due', async () => {
      throw new Error('database connection reset');
    });

    const handled = await service.handleMessage(message({ receiveCount: 1 }));

    expect(handled).toBe('retry_scheduled');
    expect(transport.deleted).toEqual([]);
    expect(transport.visibility).toEqual([{ receiptHandle: 'rh-1', timeoutSeconds: 10 }]);
    expect(service.health().stats.retried).toBe(1);
  });

  it('leaves a permanent failure for the queue redrive path', async () => {
    const { service, transport, handlers } = build();
    handlers.set('quotes.expire_due', async () => {
      throw new AppError('INVALID_SCHEDULE', 'nothing to expire', 422);
    });

    const handled = await service.handleMessage(message({ receiveCount: 2 }));

    expect(handled).toBe('redrive');
    expect(transport.deleted).toEqual([]);
    expect(transport.visibility[0]?.timeoutSeconds).toBe(20);
  });

  it('treats an unknown event type as poison and never deletes it', async () => {
    const logs: ConsumerLogEntry[] = [];
    const { service, transport } = build({}, logs);
    transport.queue.push(
      message({
        receiptHandle: 'rh-poison',
        receiveCount: 5,
        body: buildEnvelope({
          eventId: 'evt-unknown',
          eventType: 'payments.capture',
          aggregateType: 'payment',
          aggregateId: 'pay-1',
          occurredAt: new Date('2026-04-01T00:00:00.000Z'),
        }),
      }),
    );

    const handled = await service.handleMessage(transport.queue[0]!);

    expect(handled).toBe('redrive');
    expect(transport.deleted).toEqual([]);
    expect(logs.map((entry) => entry.event)).toContain('sqs.message_poison');
    expect(service.health().stats.unknownEventType).toBe(1);
    expect(service.health().stats.redriven).toBe(1);
  });

  it('never touches the inbox for a malformed body', async () => {
    const { service, transport, inbox } = build();
    transport.queue.push(message({ body: '{"schemaVersion":1', receiptHandle: 'rh-bad' }));

    const handled = await service.handleMessage(transport.queue[0]!);

    expect(handled).toBe('redrive');
    expect(inbox.calls).toBe(0);
    expect(transport.deleted).toEqual([]);
    expect(service.health().stats.malformed).toBe(1);
  });

  it('bounds each receive by the free concurrency slots', async () => {
    const { service, transport } = build({ maxConcurrency: 2 });
    for (let index = 0; index < 5; index += 1) {
      transport.queue.push(
        message({
          messageId: `m-${index}`,
          receiptHandle: `rh-${index}`,
          body: buildEnvelope({
            eventId: `evt-${index}`,
            eventType: 'quotes.expire_due',
            aggregateType: 'quote',
            aggregateId: `quote-${index}`,
            occurredAt: new Date('2026-04-01T00:00:00.000Z'),
          }),
        }),
      );
    }

    await service.pollOnce();

    expect(transport.receiveCalls[0]?.maxMessages).toBe(2);
    expect(transport.deleted).toHaveLength(2);
  });

  it('extends visibility while a handler is still running', async () => {
    vi.useFakeTimers();
    const { service, transport, handlers } = build({
      visibilityTimeoutSeconds: 2,
      heartbeat: true,
    });
    let release: () => void = () => undefined;
    handlers.set('quotes.expire_due', async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    });

    const pending = service.handleMessage(message());
    await vi.advanceTimersByTimeAsync(1_100);
    expect(transport.visibility).toContainEqual({ receiptHandle: 'rh-1', timeoutSeconds: 2 });

    release();
    await pending;
    expect(transport.deleted).toEqual(['rh-1']);
  });

  it('reports degraded readiness when polling keeps failing', async () => {
    const { service, transport } = build();
    transport.failReceives = 3;

    await service.pollOnce();
    expect(service.health().consecutivePollFailures).toBe(1);
    await service.pollOnce();
    expect(service.health().status).toBe('stopped');
    await service.pollOnce();

    const health = service.health();
    expect(health.status).toBe('degraded');
    expect(health.ready).toBe(false);
    expect(health.consecutivePollFailures).toBe(3);
    expect(health.lastPollError).toContain('socket hang up');
    expect(health.stats.received).toBe(0);
  });

  it('becomes ready after one successful poll while running', async () => {
    const { service } = build();
    service.start();
    expect(service.health().status).toBe('starting');

    await vi.waitFor(() => expect(service.health().status).toBe('ready'));
    expect(service.health().ready).toBe(true);
    await service.stop();
  });

  it('stops polling on shutdown without waiting for the long poll', async () => {
    const { service, transport } = build({ waitSeconds: 20 });
    transport.blockOnReceive = true;

    service.start();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const stopped = await service.stop();

    expect(stopped.drained).toBe(true);
    expect(service.health().status).toBe('stopped');
    expect(service.health().running).toBe(false);
  });

  it('reports stopping immediately, before in-flight work finishes', async () => {
    const { service, handlers } = build({ shutdownTimeoutMs: 5_000 });
    handlers.set('quotes.expire_due', async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });

    service.start();
    const stopping = service.stop();
    expect(service.health().status).toBe('stopping');
    expect(service.health().ready).toBe(false);
    expect((await stopping).drained).toBe(true);
  });

  it('abandons in-flight work when the shutdown deadline passes', async () => {
    const { service, transport, handlers } = build({ shutdownTimeoutMs: 30 });
    handlers.set('quotes.expire_due', async () => {
      await new Promise(() => undefined);
    });
    transport.queue.push(message({ receiptHandle: 'rh-slow' }));

    service.start();
    await vi.waitFor(() => expect(service.health().inFlight).toBe(1));
    const stopped = await service.stop();

    expect(stopped.drained).toBe(false);
    expect(stopped.inFlight).toBeGreaterThan(0);
  });
});
