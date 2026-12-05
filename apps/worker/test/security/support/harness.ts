import { InboxRepository } from '@hs/backend/src/reliability/inbox/inbox.repository.js';
import {
  InboxService,
  type DeliveryOutcome,
} from '@hs/backend/src/reliability/inbox/inbox.service.js';
import { buildEnvelope } from '@hs/backend/src/reliability/sqs/envelope.js';
import {
  DEFAULT_CONSUMER_OPTIONS,
  SqsService,
  type ConsumerLogEntry,
  type EventHandler,
  type SqsConsumerOptions,
} from '@hs/backend/src/reliability/sqs/sqs.service.js';
import type {
  ChangeVisibilityRequest,
  ReceiveRequest,
  ReceivedMessage,
  SqsQueueTransport,
} from '@hs/backend/src/reliability/sqs/transport.js';
import { FakeClock } from '@hs/backend/src/reliability/testing/fake-clock.js';

/**
 * Queue stand-in for the adversarial suite.
 *
 * Unlike the R08-M test fake it also emulates redrive to a DLQ and injectable
 * transport failures, because the security tests need to prove that a failing
 * acknowledgement or visibility call never loses or double-applies work.
 */
export class SecurityQueue implements SqsQueueTransport {
  readonly deleted: string[] = [];
  readonly visibilityChanges: ChangeVisibilityRequest[] = [];
  readonly deadLetters: ReceivedMessage[] = [];
  readonly receiveRequests: ReceiveRequest[] = [];

  maxReceiveCount = 5;
  failDeletes = 0;
  failVisibilityChanges = 0;

  private readonly messages: StoredMessage[] = [];

  get liveCount(): number {
    return this.messages.length;
  }

  send(body: string, options: { messageId?: string; receiveCount?: number } = {}): ReceivedMessage {
    const message: StoredMessage = {
      messageId: options.messageId ?? `msg-${this.messages.length + 1}`,
      receiptHandle: `rh-${this.messages.length + 1}-${Math.random().toString(36).slice(2, 8)}`,
      body,
      receiveCount: options.receiveCount ?? 0,
      sentAt: new Date('2026-06-01T00:00:00.000Z'),
      hiddenUntil: 0,
    };
    this.messages.push(message);
    return message;
  }

  async receive(request: ReceiveRequest): Promise<readonly ReceivedMessage[]> {
    this.receiveRequests.push(request);
    this.redriveExhausted();
    const now = Date.now();
    const visible = this.messages.filter((message) => message.hiddenUntil <= now);
    return visible.slice(0, request.maxMessages).map((message) => {
      message.receiveCount += 1;
      message.hiddenUntil = now + request.visibilityTimeoutSeconds * 1000;
      return {
        messageId: message.messageId,
        receiptHandle: message.receiptHandle,
        body: message.body,
        receiveCount: message.receiveCount,
        sentAt: message.sentAt,
      };
    });
  }

  async delete(receiptHandle: string): Promise<void> {
    if (this.failDeletes > 0) {
      this.failDeletes -= 1;
      throw new Error('sqs delete timed out');
    }
    const index = this.messages.findIndex((message) => message.receiptHandle === receiptHandle);
    if (index >= 0) {
      this.messages.splice(index, 1);
      this.deleted.push(receiptHandle);
    }
  }

  async changeVisibility(request: ChangeVisibilityRequest): Promise<void> {
    if (this.failVisibilityChanges > 0) {
      this.failVisibilityChanges -= 1;
      throw new Error('sqs change visibility timed out');
    }
    this.visibilityChanges.push(request);
    const message = this.messages.find((entry) => entry.receiptHandle === request.receiptHandle);
    if (message) message.hiddenUntil = Date.now() + request.timeoutSeconds * 1000;
  }

  /** Simulates the visibility timeout elapsing so a message can be redelivered. */
  expireVisibility(): void {
    for (const message of this.messages) message.hiddenUntil = 0;
  }

  private redriveExhausted(): void {
    for (const message of [...this.messages]) {
      if (message.receiveCount < this.maxReceiveCount) continue;
      this.messages.splice(this.messages.indexOf(message), 1);
      this.deadLetters.push({
        messageId: message.messageId,
        receiptHandle: message.receiptHandle,
        body: message.body,
        receiveCount: message.receiveCount,
        sentAt: message.sentAt,
      });
    }
  }
}

type Database = ConstructorParameters<typeof InboxRepository>[0];

interface StoredMessage {
  messageId: string;
  receiptHandle: string;
  body: string;
  receiveCount: number;
  sentAt: Date | null;
  hiddenUntil: number;
}

/** The subset of `InboxService` the consumer needs. */
export interface InboxDelivererLike {
  deliver(input: {
    readonly consumer: string;
    readonly messageKey: string;
    readonly handler: () => Promise<void>;
  }): Promise<DeliveryOutcome>;
}

export class RecordingInbox implements InboxDelivererLike {
  readonly processed = new Set<string>();
  readonly processing = new Set<string>();
  calls = 0;

  async deliver(input: {
    readonly consumer: string;
    readonly messageKey: string;
    readonly handler: () => Promise<void>;
  }) {
    if (this.processed.has(input.messageKey)) {
      return { status: 'duplicate' as const, processedAt: new Date('2026-06-01T00:00:00.000Z') };
    }
    if (this.processing.has(input.messageKey)) return { status: 'in_flight' as const };
    this.processing.add(input.messageKey);
    this.calls += 1;
    try {
      await input.handler();
      this.processing.delete(input.messageKey);
      this.processed.add(input.messageKey);
      return { status: 'processed' as const, attempts: 1 };
    } catch (error) {
      this.processing.delete(input.messageKey);
      throw error;
    }
  }
}

export function body(
  eventType: string,
  overrides: {
    eventId?: string;
    aggregateType?: string;
    aggregateId?: string;
    occurredAt?: Date;
    correlationId?: string;
    requestId?: string;
    payload?: Record<string, unknown>;
  } = {},
): string {
  return buildEnvelope({
    eventId: overrides.eventId ?? 'evt-1',
    eventType,
    aggregateType: overrides.aggregateType ?? 'quote',
    aggregateId: overrides.aggregateId ?? 'quote-1',
    occurredAt: overrides.occurredAt ?? new Date('2026-06-01T09:00:00.000Z'),
    ...(overrides.correlationId !== undefined ? { correlationId: overrides.correlationId } : {}),
    ...(overrides.requestId !== undefined ? { requestId: overrides.requestId } : {}),
    ...(overrides.payload !== undefined ? { payload: overrides.payload } : {}),
  });
}

export interface ConsumerHarness<I extends InboxDelivererLike = RecordingInbox> {
  readonly service: SqsService;
  readonly queue: SecurityQueue;
  readonly inbox: I;
  readonly logs: ConsumerLogEntry[];
  readonly calls: string[];
  readonly clock: FakeClock;
}

export interface HarnessInput<I extends InboxDelivererLike = RecordingInbox> {
  readonly handlers?: ReadonlyArray<[string, EventHandler]>;
  readonly options?: Partial<SqsConsumerOptions>;
  readonly inbox?: I;
  readonly queue?: SecurityQueue;
}

export function harness<I extends InboxDelivererLike = RecordingInbox>(
  input: HarnessInput<I> = {},
): ConsumerHarness<I> {
  const queue = input.queue ?? new SecurityQueue();
  const inbox = input.inbox ?? (new RecordingInbox() as unknown as I);
  const logs: ConsumerLogEntry[] = [];
  const calls: string[] = [];
  const clock = new FakeClock(new Date('2026-06-01T10:00:00.000Z'));
  const handlers = new Map<string, EventHandler>(
    input.handlers ?? [
      [
        'quotes.expire_due',
        async (envelope) => {
          calls.push(envelope.eventId);
        },
      ],
    ],
  );
  const service = new SqsService(
    queue,
    inbox,
    handlers,
    {
      ...DEFAULT_CONSUMER_OPTIONS,
      waitSeconds: 0,
      heartbeat: false,
      autostart: false,
      ...input.options,
    },
    clock,
    (entry) => logs.push(entry),
  );
  return { service, queue, inbox, logs, calls, clock };
}

/** Real inbox bound to a disposable database. */
export function realInbox(db: Database, clock = new FakeClock(new Date('2026-06-01T10:00:00.000Z'))) {
  return new InboxService(new InboxRepository(db), clock);
}
