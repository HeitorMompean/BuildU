import { Injectable } from '@nestjs/common';

import { AppError } from '../../common/errors/app-error.js';
import type { JobEventEnvelope } from '../../reliability/sqs/envelope.js';
import type { EventHandler, HandlerRegistry } from '../../reliability/sqs/sqs.service.js';
import { NotificationsService } from './notifications.service.js';

/** Event type a producer enqueues (through the outbox) to request delivery. */
export const NOTIFICATION_DELIVERY_EVENT = 'notifications.deliver';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Consumer seam for the worker.
 *
 * The handler is exported from the notifications module so the worker's
 * composition root only has to register it; this assignment does not own
 * `apps/worker` or the SQS core (reported as a blocker). Duplicate deliveries
 * are safe: terminal delivery rows are never sent twice, and the inbox records
 * the event before it is redelivered.
 */
@Injectable()
export class NotificationDeliveryHandler {
  constructor(private readonly notifications: NotificationsService) {}

  async handle(envelope: JobEventEnvelope): Promise<void> {
    if (envelope.eventType !== NOTIFICATION_DELIVERY_EVENT) {
      throw new AppError('UNKNOWN_EVENT_TYPE', 'this handler only accepts notification deliveries', 400);
    }
    const notificationId = envelope.payload['notificationId'];
    if (typeof notificationId !== 'string' || !UUID.test(notificationId)) {
      throw new AppError('INVALID_NOTIFICATION_PAYLOAD', 'notificationId must be a uuid', 400);
    }
    await this.notifications.deliver(notificationId);
  }

  get handlers(): HandlerRegistry {
    const handlers = new Map<string, EventHandler>();
    handlers.set(NOTIFICATION_DELIVERY_EVENT, (envelope) => this.handle(envelope));
    return handlers;
  }
}
