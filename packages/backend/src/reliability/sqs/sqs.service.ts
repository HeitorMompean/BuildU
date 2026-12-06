import {
  Inject,
  Injectable,
  Optional,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';

import { CLOCK, systemClock, type Clock } from '../clock.js';
import type { DeliveryOutcome } from '../inbox/inbox.service.js';
import { parseEnvelope, UnknownEventTypeError, type JobEventEnvelope } from './envelope.js';
import { classifyFailure, visibilityDelaySeconds, type FailureClass } from './retry.js';
import { INBOX_DELIVERER, SQS_CONSUMER_OPTIONS, SQS_HANDLERS, SQS_TRANSPORT } from './tokens.js';
import type { ReceivedMessage, SqsQueueTransport } from './transport.js';

/** Minimal inbox surface the consumer needs; `InboxService` satisfies it. */
export interface InboxDeliverer {
  deliver(input: {
    readonly consumer: string;
    readonly messageKey: string;
    readonly handler: () => Promise<void>;
  }): Promise<DeliveryOutcome>;
}

export type EventHandler = (envelope: JobEventEnvelope) => Promise<void>;
export type HandlerRegistry = ReadonlyMap<string, EventHandler>;

export interface SqsConsumerOptions {
  /** Matches `inbox_messages.consumer`; lower snake case. */
  readonly consumerName: string;
  readonly maxConcurrency: number;
  readonly waitSeconds: number;
  readonly visibilityTimeoutSeconds: number;
  /** SQS `maxReceiveCount`; the queue redrives a message after this many receives. */
  readonly maxReceiveCount: number;
  readonly shutdownTimeoutMs: number;
  /** Extends visibility while a handler is still running. */
  readonly heartbeat: boolean;
  /** Tests and diagnostics can construct the consumer without polling. */
  readonly autostart: boolean;
}

export const DEFAULT_CONSUMER_OPTIONS: SqsConsumerOptions = {
  consumerName: 'domain_jobs',
  maxConcurrency: 4,
  waitSeconds: 20,
  visibilityTimeoutSeconds: 120,
  maxReceiveCount: 5,
  shutdownTimeoutMs: 25_000,
  heartbeat: true,
  autostart: true,
};

/** Smallest pause between empty polls; prevents a hot receive loop. */
export const IDLE_POLL_PAUSE_MS = 500;

export type ConsumerStatus = 'stopped' | 'starting' | 'ready' | 'degraded' | 'stopping';

export interface ConsumerHealth {
  readonly status: ConsumerStatus;
  readonly ready: boolean;
  readonly running: boolean;
  readonly inFlight: number;
  readonly capacity: number;
  readonly lastPollAt: string | null;
  readonly lastPollError: string | null;
  readonly consecutivePollFailures: number;
  readonly stats: Readonly<ConsumerStats>;
}

export interface ConsumerStats {
  readonly received: number;
  readonly processed: number;
  readonly duplicates: number;
  readonly inFlightSkipped: number;
  readonly retried: number;
  readonly redriven: number;
  readonly deleted: number;
  readonly malformed: number;
  readonly unknownEventType: number;
}

export type MessageDisposition =
  | 'deleted'
  | 'duplicate'
  | 'in_flight'
  | 'retry_scheduled'
  | 'redrive'
  | 'shutdown';

export type ConsumerLogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface ConsumerLogEntry {
  readonly level: ConsumerLogLevel;
  readonly event: string;
  readonly ts: string;
  readonly [field: string]: unknown;
}

export type ConsumerLogger = (entry: ConsumerLogEntry) => void;

const defaultLogger: ConsumerLogger = (entry) => {
  const line = JSON.stringify(entry);
  if (entry.level === 'error') console.error(line);
  else if (entry.level === 'warn') console.warn(line);
  else console.log(line);
};

function positiveInt(value: number, fallback: number, max: number): number {
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.trunc(value), max);
}

/**
 * SQS long-polling consumer.
 *
 * Delivery semantics (at-least-once, never exactly-once):
 * - A message is deleted only after the inbox records durable success. A crash
 *   between the handler and the delete re-delivers the message; the inbox then
 *   reports a duplicate and the consumer deletes it without re-running work.
 * - A redelivery while the first attempt is still running is left alone
 *   (`in_flight`): the original attempt owns deletion.
 * - Transient failures extend visibility with exponential backoff; permanent
 *   ones are left to SQS `maxReceiveCount`, which redrives poison messages to
 *   the DLQ. Nothing is retried in process beyond the single attempt per poll.
 * - Shutdown stops polling immediately, lets in-flight handlers finish up to a
 *   timeout, and abandons the rest by leaving their visibility alone.
 */
@Injectable()
export class SqsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly options: SqsConsumerOptions;
  private readonly clock: Clock;
  private readonly logger: ConsumerLogger;
  private readonly inFlight = new Set<Promise<void>>();
  private readonly abort = new AbortController();

  private running = false;
  private stopping = false;
  private loopPromise: Promise<void> | null = null;
  private abortWait: (() => void) | null = null;
  private lastPollAt: Date | null = null;
  private lastPollError: string | null = null;
  private consecutivePollFailures = 0;
  private counters = {
    received: 0,
    processed: 0,
    duplicates: 0,
    inFlightSkipped: 0,
    retried: 0,
    redriven: 0,
    deleted: 0,
    malformed: 0,
    unknownEventType: 0,
  };

  constructor(
    @Inject(SQS_TRANSPORT) private readonly transport: SqsQueueTransport,
    @Inject(INBOX_DELIVERER) private readonly inbox: InboxDeliverer,
    @Inject(SQS_HANDLERS) private readonly handlers: HandlerRegistry,
    @Inject(SQS_CONSUMER_OPTIONS) options: SqsConsumerOptions,
    @Optional() @Inject(CLOCK) clock: Clock = systemClock,
    @Optional() logger?: ConsumerLogger,
  ) {
    this.options = {
      ...options,
      maxConcurrency: positiveInt(options.maxConcurrency, DEFAULT_CONSUMER_OPTIONS.maxConcurrency, 50),
      waitSeconds: Math.min(Math.max(options.waitSeconds, 0), 20),
      visibilityTimeoutSeconds: positiveInt(
        options.visibilityTimeoutSeconds,
        DEFAULT_CONSUMER_OPTIONS.visibilityTimeoutSeconds,
        12 * 60 * 60,
      ),
      maxReceiveCount: positiveInt(options.maxReceiveCount, DEFAULT_CONSUMER_OPTIONS.maxReceiveCount, 1000),
      shutdownTimeoutMs: positiveInt(
        options.shutdownTimeoutMs,
        DEFAULT_CONSUMER_OPTIONS.shutdownTimeoutMs,
        10 * 60_000,
      ),
    };
    this.clock = clock;
    this.logger = logger ?? defaultLogger;
  }

  onApplicationBootstrap(): void {
    if (this.options.autostart) this.start();
  }

  /**
   * Drains before the pool closes: Nest runs every `beforeApplicationShutdown`
   * hook before any `onApplicationShutdown` hook.
   */
  async beforeApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  /** Starts the polling loop; resolves once the loop is scheduled. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.stopping = false;
    this.abortWait = null;
    this.logger({ level: 'info', event: 'sqs.consumer_starting', ts: this.nowIso(), consumer: this.options.consumerName });
    this.loopPromise = this.loop().catch((error: unknown) => {
      this.lastPollError = error instanceof Error ? error.message : String(error);
      this.logger({
        level: 'error',
        event: 'sqs.consumer_crashed',
        ts: this.nowIso(),
        consumer: this.options.consumerName,
        error: this.lastPollError,
      });
    });
  }

  async stop(): Promise<{ drained: boolean; inFlight: number }> {
    if (!this.running) return { drained: true, inFlight: this.inFlight.size };
    // Readiness flips before any await so a probe never waits for a long poll.
    this.stopping = true;
    this.running = false;
    this.abort.abort();
    this.abortWait?.();

    const drained = await this.raceWithTimeout(this.allInFlight(), this.options.shutdownTimeoutMs);
    const remaining = this.inFlight.size;
    this.stopping = false;
    this.logger({
      level: drained ? 'info' : 'warn',
      event: drained ? 'sqs.consumer_stopped' : 'sqs.consumer_shutdown_timeout',
      ts: this.nowIso(),
      consumer: this.options.consumerName,
      inFlight: remaining,
    });
    return { drained, inFlight: remaining };
  }

  /** Receives once and awaits the messages it started. Deterministic for tests. */
  async pollOnce(maxMessages = this.options.maxConcurrency): Promise<number> {
    const budget = Math.min(Math.max(maxMessages, 1), 10);
    let messages: readonly ReceivedMessage[];
    try {
      messages = await this.transport.receive({
        maxMessages: budget,
        waitSeconds: this.options.waitSeconds,
        visibilityTimeoutSeconds: this.options.visibilityTimeoutSeconds,
        signal: this.abort.signal,
      });
      this.lastPollAt = this.clock.now();
      this.lastPollError = null;
      this.consecutivePollFailures = 0;
    } catch (error) {
      if (this.stopping) return 0;
      this.consecutivePollFailures += 1;
      this.lastPollError = error instanceof Error ? error.message : String(error);
      this.logger({
        level: 'error',
        event: 'sqs.poll_failed',
        ts: this.nowIso(),
        consumer: this.options.consumerName,
        consecutiveFailures: this.consecutivePollFailures,
        error: this.lastPollError,
      });
      return 0;
    }

    this.counters.received += messages.length;
    const started = messages.map((message) => this.track(message));
    await Promise.allSettled(started);
    return messages.length;
  }

  /** Handles one message and decides its queue disposition. */
  async handleMessage(message: ReceivedMessage): Promise<MessageDisposition> {
    let envelope: JobEventEnvelope;
    try {
      envelope = parseEnvelope(message.body);
    } catch (error) {
      this.counters.malformed += 1;
      return this.failMessage(message, 'malformed', error);
    }

    const handler = this.handlers.get(envelope.eventType);
    if (!handler) {
      this.counters.unknownEventType += 1;
      return this.failMessage(message, 'unknown_event_type', new UnknownEventTypeError(envelope.eventType), envelope);
    }

    const stopHeartbeat = this.startHeartbeat(message);
    try {
      const outcome = await this.inbox.deliver({
        consumer: this.options.consumerName,
        messageKey: envelope.eventId,
        handler: () => handler(envelope),
      });
      if (outcome.status === 'processed' || outcome.status === 'duplicate') {
        const deleted = await this.deleteMessage(message, envelope);
        if (outcome.status === 'duplicate') {
          this.counters.duplicates += 1;
          this.log('info', 'sqs.duplicate_deleted', envelope, { messageId: message.messageId });
          return 'duplicate';
        }
        this.counters.processed += 1;
        this.log('info', 'sqs.message_processed', envelope, {
          messageId: message.messageId,
          attempts: outcome.attempts,
        });
        return deleted ? 'deleted' : 'retry_scheduled';
      }

      // Another attempt currently owns this event; it decides the outcome and
      // deletes the message. Deleting here would drop work that may still fail.
      this.counters.inFlightSkipped += 1;
      this.log('warn', 'sqs.delivery_in_flight', envelope, {
        messageId: message.messageId,
        receiveCount: message.receiveCount,
      });
      return 'in_flight';
    } catch (error) {
      const failure = classifyFailure(error);
      this.log('error', 'sqs.handler_failed', envelope, {
        messageId: message.messageId,
        receiveCount: message.receiveCount,
        failure,
        error: this.errorMessage(error),
      });
      if (failure === 'permanent') return this.failMessage(message, 'permanent', error, envelope);
      return this.retryMessage(message, error, envelope);
    } finally {
      stopHeartbeat();
    }
  }

  health(): ConsumerHealth {
    const status: ConsumerStatus = this.stopping
      ? 'stopping'
      : this.consecutivePollFailures >= 3
        ? 'degraded'
        : this.lastPollAt === null
          ? this.running
            ? 'starting'
            : 'stopped'
          : this.running
            ? 'ready'
            : 'stopped';
    return {
      status,
      ready: status === 'ready',
      running: this.running,
      inFlight: this.inFlight.size,
      capacity: Math.max(0, this.options.maxConcurrency - this.inFlight.size),
      lastPollAt: this.lastPollAt ? this.lastPollAt.toISOString() : null,
      lastPollError: this.lastPollError,
      consecutivePollFailures: this.consecutivePollFailures,
      stats: { ...this.counters },
    };
  }

  get consumerName(): string {
    return this.options.consumerName;
  }

  private async loop(): Promise<void> {
    while (this.running) {
      const capacity = this.options.maxConcurrency - this.inFlight.size;
      if (capacity <= 0) {
        await this.waitForCapacity();
        continue;
      }
      const received = await this.pollOnce(capacity);
      if (!this.running) break;
      if (this.consecutivePollFailures > 0) {
        const backoffMs = Math.min(1_000 * 2 ** Math.min(this.consecutivePollFailures, 4), 30_000);
        await this.sleep(backoffMs);
      } else if (received === 0) {
        // A queue can answer an empty receive immediately even with long
        // polling. Pause briefly so the loop cannot spin on a hot queue.
        await this.sleep(IDLE_POLL_PAUSE_MS);
      }
    }
  }

  private track(message: ReceivedMessage): Promise<void> {
    const task = this.handleMessage(message)
      .then((disposition) => {
        if (disposition !== 'deleted' && disposition !== 'duplicate') return;
      })
      .catch((error: unknown) => {
        this.logger({
          level: 'error',
          event: 'sqs.message_failed',
          ts: this.nowIso(),
          consumer: this.options.consumerName,
          messageId: message.messageId,
          error: this.errorMessage(error),
        });
      })
      .finally(() => {
        this.inFlight.delete(task);
      });
    this.inFlight.add(task);
    return task;
  }

  /** Permanent failures and poison messages: leave the message to SQS. */
  private async failMessage(
    message: ReceivedMessage,
    reason: 'permanent' | 'malformed' | 'unknown_event_type',
    error: unknown,
    envelope?: JobEventEnvelope,
  ): Promise<MessageDisposition> {
    const poison = message.receiveCount >= this.options.maxReceiveCount;
    this.counters.retried += 1;
    this.counters.redriven += poison ? 1 : 0;
    this.log(poison ? 'error' : 'warn', poison ? 'sqs.message_poison' : 'sqs.message_redrive', envelope, {
      messageId: message.messageId,
      receiveCount: message.receiveCount,
      maxReceiveCount: this.options.maxReceiveCount,
      reason,
      failure: error instanceof Error ? error.name : 'UnknownError',
      error: this.errorMessage(error),
    });

    // Shorten the wait for a redrive, but never hot-loop a poison message.
    const delay = Math.min(visibilityDelaySeconds(message.receiveCount), this.options.visibilityTimeoutSeconds);
    try {
      await this.transport.changeVisibility({ receiptHandle: message.receiptHandle, timeoutSeconds: delay });
    } catch (visibilityError) {
      this.logger({
        level: 'warn',
        event: 'sqs.visibility_change_failed',
        ts: this.nowIso(),
        consumer: this.options.consumerName,
        messageId: message.messageId,
        error: this.errorMessage(visibilityError),
      });
    }
    return 'redrive';
  }

  /** Transient failure: hide the message for a bounded backoff and let SQS retry. */
  private async retryMessage(
    message: ReceivedMessage,
    error: unknown,
    envelope: JobEventEnvelope,
  ): Promise<MessageDisposition> {
    const failure: FailureClass = 'transient';
    const delay = Math.min(
      visibilityDelaySeconds(message.receiveCount),
      this.options.visibilityTimeoutSeconds,
    );
    this.counters.retried += 1;
    this.log('warn', 'sqs.message_retry_scheduled', envelope, {
      messageId: message.messageId,
      receiveCount: message.receiveCount,
      delaySeconds: delay,
      failure,
      error: this.errorMessage(error),
    });
    try {
      await this.transport.changeVisibility({ receiptHandle: message.receiptHandle, timeoutSeconds: delay });
    } catch (visibilityError) {
      this.logger({
        level: 'warn',
        event: 'sqs.visibility_change_failed',
        ts: this.nowIso(),
        consumer: this.options.consumerName,
        messageId: message.messageId,
        error: this.errorMessage(visibilityError),
      });
    }
    return 'retry_scheduled';
  }

  private async deleteMessage(message: ReceivedMessage, envelope: JobEventEnvelope): Promise<boolean> {
    try {
      await this.transport.delete(message.receiptHandle);
      this.counters.deleted += 1;
      return true;
    } catch (error) {
      // The work is durable; a failed delete only causes a duplicate delivery,
      // which the inbox absorbs. Never fail the message for this.
      this.log('warn', 'sqs.delete_failed', envelope, {
        messageId: message.messageId,
        error: this.errorMessage(error),
      });
      return false;
    }
  }

  private startHeartbeat(message: ReceivedMessage): () => void {
    if (!this.options.heartbeat || this.options.visibilityTimeoutSeconds <= 0) return () => undefined;
    const intervalMs = Math.max(1_000, Math.floor(this.options.visibilityTimeoutSeconds * 500));
    const timer = setInterval(() => {
      void this.transport
        .changeVisibility({
          receiptHandle: message.receiptHandle,
          timeoutSeconds: this.options.visibilityTimeoutSeconds,
        })
        .catch((error: unknown) => {
          this.logger({
            level: 'warn',
            event: 'sqs.visibility_extension_failed',
            ts: this.nowIso(),
            consumer: this.options.consumerName,
            messageId: message.messageId,
            error: this.errorMessage(error),
          });
        });
    }, intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  private async waitForCapacity(): Promise<void> {
    const pending = [...this.inFlight];
    if (pending.length === 0) return;
    await Promise.race([Promise.allSettled(pending), this.abortPromise()]);
  }

  private abortPromise(): Promise<void> {
    return new Promise<void>((resolve) => {
      if (this.abort.signal.aborted) {
        resolve();
        return;
      }
      this.abortWait = resolve;
      this.abort.signal.addEventListener('abort', () => resolve(), { once: true });
    });
  }

  private async sleep(ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    await Promise.race([
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
        timer.unref?.();
      }),
      this.abortPromise(),
    ]);
    if (timer) clearTimeout(timer);
  }

  private allInFlight(): Promise<unknown> {
    return Promise.allSettled([...this.inFlight]);
  }

  private async raceWithTimeout(work: Promise<unknown>, timeoutMs: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      timer.unref?.();
    });
    const finished = work.then(() => true);
    const drained = await Promise.race([finished, timeout]);
    if (timer) clearTimeout(timer);
    return drained;
  }

  private log(
    level: ConsumerLogLevel,
    event: string,
    envelope: JobEventEnvelope | undefined,
    fields: Record<string, unknown> = {},
  ): void {
    this.logger({
      level,
      event,
      ts: this.nowIso(),
      ...(envelope
        ? {
            eventId: envelope.eventId,
            eventType: envelope.eventType,
            correlationId: envelope.correlationId,
            requestId: envelope.requestId,
          }
        : {}),
      ...fields,
    });
  }

  private errorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return message.slice(0, 500);
  }

  private nowIso(): string {
    return this.clock.now().toISOString();
  }
}
