import { describe, expect, it, vi } from 'vitest';

import type { JobEventEnvelope } from '../../reliability/sqs/envelope.js';
import { NOTIFICATION_DELIVERY_EVENT, NotificationDeliveryHandler } from './delivery-handler.js';
import type { NotificationsService } from './notifications.service.js';

const NOTIFICATION_ID = '22222222-2222-4222-8222-222222222222';

function envelope(overrides: Partial<JobEventEnvelope> = {}): JobEventEnvelope {
  return {
    schemaVersion: 1,
    eventId: 'event-1',
    eventType: NOTIFICATION_DELIVERY_EVENT,
    aggregateType: 'notification',
    aggregateId: NOTIFICATION_ID,
    occurredAt: new Date('2026-03-01T10:00:00.000Z'),
    correlationId: 'corr-1',
    requestId: null,
    payload: { notificationId: NOTIFICATION_ID },
    bodyBytes: 120,
    ...overrides,
  };
}

function handlerFor(deliver: (id: string) => Promise<unknown>): NotificationDeliveryHandler {
  const service = { deliver: vi.fn(deliver) } as unknown as NotificationsService;
  return new NotificationDeliveryHandler(service);
}

describe('NotificationDeliveryHandler', () => {
  it('registers exactly the delivery event', () => {
    const handler = handlerFor(async () => undefined);
    expect([...handler.handlers.keys()]).toEqual([NOTIFICATION_DELIVERY_EVENT]);
  });

  it('delegates a valid payload once', async () => {
    const deliver = vi.fn(async () => ({ sent: 1, skipped: 0, failed: 0 }));
    const handler = new NotificationDeliveryHandler({ deliver } as unknown as NotificationsService);
    await handler.handle(envelope());
    expect(deliver).toHaveBeenCalledWith(NOTIFICATION_ID);
  });

  it('rejects a non-uuid payload as permanent', async () => {
    const handler = handlerFor(async () => undefined);
    await expect(
      handler.handle(envelope({ payload: { notificationId: 'not-a-uuid' } })),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects another event type', async () => {
    const handler = handlerFor(async () => undefined);
    await expect(
      handler.handle(envelope({ eventType: 'quotes.expire_due' })),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('propagates a transient delivery failure so SQS retries', async () => {
    const handler = handlerFor(async () => {
      throw Object.assign(new Error('provider down'), { status: 503 });
    });
    await expect(handler.handle(envelope())).rejects.toMatchObject({ status: 503 });
  });
});
