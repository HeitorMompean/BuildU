import type {
  ChangeVisibilityRequest,
  ReceiveRequest,
  ReceivedMessage,
  SqsQueueTransport,
} from '@hs/backend/src/reliability/sqs/transport.js';

/** In-memory standard queue with visibility semantics good enough for tests. */
export class FakeSqsQueue implements SqsQueueTransport {
  readonly deleted: string[] = [];
  readonly visibility: ChangeVisibilityRequest[] = [];
  readonly receiveCalls: ReceiveRequest[] = [];
  readonly queue: ReceivedMessage[] = [];
  private readonly hiddenUntil = new Map<string, number>();

  async receive(request: ReceiveRequest): Promise<readonly ReceivedMessage[]> {
    this.receiveCalls.push(request);
    const now = Date.now();
    const visible = this.queue.filter(
      (message) => (this.hiddenUntil.get(message.receiptHandle) ?? 0) <= now,
    );
    const batch = visible.slice(0, request.maxMessages);
    for (const message of batch) {
      this.hiddenUntil.set(
        message.receiptHandle,
        now + request.visibilityTimeoutSeconds * 1000,
      );
      this.queue.splice(this.queue.indexOf(message), 1);
    }
    return batch;
  }

  async delete(receiptHandle: string): Promise<void> {
    this.deleted.push(receiptHandle);
    this.hiddenUntil.delete(receiptHandle);
  }

  async changeVisibility(request: ChangeVisibilityRequest): Promise<void> {
    this.visibility.push(request);
    this.hiddenUntil.set(request.receiptHandle, Date.now() + request.timeoutSeconds * 1000);
  }

  /** Makes a hidden message visible again, as SQS does after the timeout. */
  redeliver(message: ReceivedMessage): void {
    this.hiddenUntil.delete(message.receiptHandle);
    this.queue.push(message);
  }
}
