import { Inject, Injectable, Optional } from '@nestjs/common';

import { AppError } from '../../common/errors/app-error.js';
import { CLOCK, systemClock, type Clock } from '../clock.js';
import { InboxRepository, type InboxRow } from './inbox.repository.js';

const CONSUMER = /^[a-z][a-z0-9_]{1,63}$/;

export type DeliveryOutcome =
  | { readonly status: 'processed'; readonly attempts: number }
  | { readonly status: 'duplicate'; readonly processedAt: Date }
  | { readonly status: 'in_flight' }
  | { readonly status: 'failed'; readonly error: string; readonly attempts: number };

/**
 * Consumer inbox for SQS at-least-once delivery.
 *
 * The handler runs at most once per accepted claim, but a failure releases the
 * message for an explicit retry, and a redelivery during processing is ignored
 * rather than executed twice concurrently. Processed messages are permanent
 * duplicates: the first successful outcome stands.
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly repo: InboxRepository,
    @Optional() @Inject(CLOCK) private readonly clock: Clock = systemClock,
  ) {}

  async deliver(input: {
    readonly consumer: string;
    readonly messageKey: string;
    readonly handler: () => Promise<void>;
  }): Promise<DeliveryOutcome> {
    if (!CONSUMER.test(input.consumer)) {
      throw new AppError('INVALID_CONSUMER', 'consumer must be lower snake case', 400);
    }
    if (input.messageKey.length < 1 || input.messageKey.length > 200) {
      throw new AppError('INVALID_MESSAGE_KEY', 'message key must be 1-200 characters', 400);
    }

    const claim = await this.repo.claim({
      consumer: input.consumer,
      messageKey: input.messageKey,
      now: this.clock.now(),
    });
    if (claim.kind === 'duplicate') return { status: 'duplicate', processedAt: claim.processedAt };
    if (claim.kind === 'in_flight') return { status: 'in_flight' };

    try {
      await input.handler();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.repo.markFailed({ id: claim.id, now: this.clock.now(), error: message });
      // The failure is recorded, but SQS must hear about it so it can retry.
      throw error;
    }
    await this.repo.markProcessed({ id: claim.id, now: this.clock.now() });
    return { status: 'processed', attempts: claim.attempts };
  }

  async find(consumer: string, messageKey: string): Promise<InboxRow | null> {
    return this.repo.find(consumer, messageKey);
  }

  async failedCount(): Promise<number> {
    return this.repo.countFailed();
  }
}
