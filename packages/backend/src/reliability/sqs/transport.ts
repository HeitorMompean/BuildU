/**
 * The narrow queue surface the consumer needs. Keeping it an interface lets
 * tests run the real consumer against an in-memory queue, and keeps AWS SDK
 * types out of the polling logic.
 */
export interface ReceivedMessage {
  readonly messageId: string;
  readonly receiptHandle: string;
  readonly body: string;
  /** SQS `ApproximateReceiveCount`; 1 on the first delivery. */
  readonly receiveCount: number;
  readonly sentAt: Date | null;
}

export interface ReceiveRequest {
  /** SQS accepts at most 10 messages per call. */
  readonly maxMessages: number;
  /** Long-poll duration; the specification uses 20 seconds. */
  readonly waitSeconds: number;
  readonly visibilityTimeoutSeconds: number;
  readonly signal?: AbortSignal;
}

export interface ChangeVisibilityRequest {
  readonly receiptHandle: string;
  readonly timeoutSeconds: number;
  readonly signal?: AbortSignal;
}

export interface SqsQueueTransport {
  receive(request: ReceiveRequest): Promise<readonly ReceivedMessage[]>;
  /** Acknowledges durable success. Must be called only after success is stored. */
  delete(receiptHandle: string): Promise<void>;
  changeVisibility(request: ChangeVisibilityRequest): Promise<void>;
}
