/**
 * In-memory SQS standard queue for tests.
 *
 * It models the parts of SQS delivery that consumer tests depend on:
 * long polling, visibility timeouts, `ApproximateReceiveCount`, redrive to a
 * dead-letter queue after `maxReceiveCount`, duplicate bodies and abortable
 * receives. It is intentionally self-contained: `@hs/testing` must not import
 * backend or AWS SDK code.
 *
 * It is not a simulator of SQS internals: FIFO ordering, at-least-once
 * redelivery timing and network failures are approximated, never guaranteed.
 */

export interface FakeSqsMessage {
  readonly messageId: string;
  readonly receiptHandle: string;
  readonly body: string;
  /** Incremented each time the message is handed to a consumer. */
  readonly receiveCount: number;
  readonly sentAt: Date | null;
}

export interface FakeSqsReceiveRequest {
  readonly maxMessages: number;
  readonly waitSeconds?: number;
  readonly visibilityTimeoutSeconds?: number;
  readonly signal?: AbortSignal;
}

export interface FakeSqsQueueOptions {
  /** Mirrors the queue's redrive policy. Defaults to the platform value of 5. */
  readonly maxReceiveCount?: number;
  /** How often a blocked long poll re-checks for visible messages. */
  readonly pollStepMs?: number;
}

export type FakeSqsEvent =
  | { readonly kind: 'sent'; readonly messageId: string }
  | { readonly kind: 'received'; readonly messageId: string; readonly receiveCount: number }
  | { readonly kind: 'deleted'; readonly messageId: string }
  | { readonly kind: 'visibility_changed'; readonly messageId: string; readonly timeoutSeconds: number }
  | { readonly kind: 'redriven'; readonly messageId: string; readonly receiveCount: number };

interface StoredMessage {
  messageId: string;
  receiptHandle: string;
  body: string;
  receiveCount: number;
  sentAt: Date | null;
  hiddenUntil: number;
}

let receiptCounter = 0;

function nextReceiptHandle(): string {
  receiptCounter += 1;
  return `receipt-${receiptCounter}`;
}

export class FakeSqsQueue {
  readonly maxReceiveCount: number;
  readonly events: FakeSqsEvent[] = [];
  readonly deadLetters: FakeSqsMessage[] = [];
  /** Bodies currently visible; hidden messages are in the queue but not ready. */
  private readonly messages: StoredMessage[] = [];
  private readonly pollStepMs: number;

  constructor(options: FakeSqsQueueOptions = {}) {
    this.maxReceiveCount = options.maxReceiveCount ?? 5;
    this.pollStepMs = Math.max(1, options.pollStepMs ?? 5);
  }

  get size(): number {
    return this.messages.length;
  }

  /** Adds a message. Two sends have independent identities, as SQS does. */
  send(body: string, options: { messageId?: string; sentAt?: Date } = {}): FakeSqsMessage {
    const messageId = options.messageId ?? `msg-${this.messages.length + 1}-${Date.now()}`;
    const stored: StoredMessage = {
      messageId,
      receiptHandle: nextReceiptHandle(),
      body,
      receiveCount: 0,
      sentAt: options.sentAt ?? new Date(),
      hiddenUntil: 0,
    };
    this.messages.push(stored);
    this.events.push({ kind: 'sent', messageId });
    return this.snapshot(stored);
  }

  /**
   * Re-delivers the same body as a new message, which is how SQS at-least-once
   * looks to a consumer when the original was deleted and later replayed.
   */
  sendDuplicate(message: FakeSqsMessage): FakeSqsMessage {
    return this.send(message.body, { messageId: message.messageId });
  }

  async receive(request: FakeSqsReceiveRequest): Promise<readonly FakeSqsMessage[]> {
    const maxMessages = Math.min(Math.max(Math.trunc(request.maxMessages), 1), 10);
    const waitMs = Math.max(0, (request.waitSeconds ?? 0) * 1000);
    const visibilitySeconds = Math.max(0, Math.trunc(request.visibilityTimeoutSeconds ?? 30));
    const deadline = Date.now() + waitMs;

    for (;;) {
      if (request.signal?.aborted) return [];
      this.redriveExhausted();

      const visible = this.messages.filter((message) => message.hiddenUntil <= Date.now());
      if (visible.length > 0) return this.deliver(visible.slice(0, maxMessages), visibilitySeconds);

      const remaining = deadline - Date.now();
      if (remaining <= 0) return [];
      await this.sleep(Math.min(remaining, this.pollStepMs), request.signal);
    }
  }

  async delete(receiptHandle: string): Promise<void> {
    const index = this.messages.findIndex((message) => message.receiptHandle === receiptHandle);
    if (index < 0) return; // deleting an already-deleted message is a no-op in SQS
    const [removed] = this.messages.splice(index, 1);
    if (removed) this.events.push({ kind: 'deleted', messageId: removed.messageId });
  }

  async changeVisibility(request: {
    readonly receiptHandle: string;
    readonly timeoutSeconds: number;
  }): Promise<void> {
    const message = this.messages.find((entry) => entry.receiptHandle === request.receiptHandle);
    if (!message) return;
    message.hiddenUntil = Date.now() + Math.max(0, request.timeoutSeconds) * 1000;
    this.events.push({
      kind: 'visibility_changed',
      messageId: message.messageId,
      timeoutSeconds: request.timeoutSeconds,
    });
  }

  /** Simulates the visibility timeout elapsing for every hidden message. */
  expireVisibility(): void {
    for (const message of this.messages) message.hiddenUntil = 0;
  }

  /** Number of messages that have not been deleted and are not in the DLQ. */
  get liveCount(): number {
    return this.messages.length;
  }

  private deliver(messages: readonly StoredMessage[], visibilitySeconds: number): FakeSqsMessage[] {
    const now = Date.now();
    return messages.map((message) => {
      message.receiveCount += 1;
      message.hiddenUntil = now + visibilitySeconds * 1000;
      this.events.push({
        kind: 'received',
        messageId: message.messageId,
        receiveCount: message.receiveCount,
      });
      return this.snapshot(message);
    });
  }

  /**
   * Real SQS moves a message to the DLQ instead of delivering it once the
   * receive count exceeds `maxReceiveCount`.
   */
  private redriveExhausted(): void {
    for (const message of [...this.messages]) {
      if (message.receiveCount < this.maxReceiveCount) continue;
      this.messages.splice(this.messages.indexOf(message), 1);
      this.deadLetters.push(this.snapshot(message));
      this.events.push({
        kind: 'redriven',
        messageId: message.messageId,
        receiveCount: message.receiveCount,
      });
    }
  }

  private snapshot(message: StoredMessage): FakeSqsMessage {
    return {
      messageId: message.messageId,
      receiptHandle: message.receiptHandle,
      body: message.body,
      receiveCount: message.receiveCount,
      sentAt: message.sentAt,
    };
  }

  private async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      if (!signal) return;
      if (signal.aborted) {
        clearTimeout(timer);
        resolve();
        return;
      }
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}
