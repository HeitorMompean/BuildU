import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';

import type {
  ChangeVisibilityRequest,
  ReceiveRequest,
  ReceivedMessage,
  SqsQueueTransport,
} from './transport.js';

/**
 * AWS SDK v3 adapter. No live calls happen in tests: the consumer is tested
 * against an in-memory transport, and this class is only constructed by the
 * worker composition root from configuration.
 */
export class AwsSqsQueueTransport implements SqsQueueTransport {
  constructor(
    private readonly client: SQSClient,
    private readonly queueUrl: string,
  ) {
    if (!queueUrl) throw new Error('SQS queue URL is required');
  }

  async receive(request: ReceiveRequest): Promise<readonly ReceivedMessage[]> {
    const response = await this.client.send(
      new ReceiveMessageCommand({
        QueueUrl: this.queueUrl,
        MaxNumberOfMessages: Math.min(Math.max(request.maxMessages, 1), 10),
        WaitTimeSeconds: Math.min(Math.max(request.waitSeconds, 0), 20),
        VisibilityTimeout: Math.max(0, Math.trunc(request.visibilityTimeoutSeconds)),
        MessageSystemAttributeNames: ['ApproximateReceiveCount', 'SentTimestamp'],
      }),
      request.signal ? { abortSignal: request.signal } : {},
    );

    return (response.Messages ?? []).flatMap((message) => {
      const receiptHandle = message.ReceiptHandle;
      const messageId = message.MessageId;
      if (!receiptHandle || !messageId) return [];
      const attributes = message.Attributes ?? {};
      const receiveCount = Number(attributes['ApproximateReceiveCount'] ?? '1');
      const sentTimestamp = Number(attributes['SentTimestamp'] ?? '');
      return [
        {
          messageId,
          receiptHandle,
          body: message.Body ?? '',
          receiveCount: Number.isFinite(receiveCount) && receiveCount > 0 ? receiveCount : 1,
          sentAt: Number.isFinite(sentTimestamp) && sentTimestamp > 0
            ? new Date(sentTimestamp)
            : null,
        },
      ];
    });
  }

  async delete(receiptHandle: string): Promise<void> {
    await this.client.send(
      new DeleteMessageCommand({ QueueUrl: this.queueUrl, ReceiptHandle: receiptHandle }),
    );
  }

  async changeVisibility(request: ChangeVisibilityRequest): Promise<void> {
    await this.client.send(
      new ChangeMessageVisibilityCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: request.receiptHandle,
        VisibilityTimeout: Math.max(0, Math.trunc(request.timeoutSeconds)),
      }),
      request.signal ? { abortSignal: request.signal } : {},
    );
  }
}
