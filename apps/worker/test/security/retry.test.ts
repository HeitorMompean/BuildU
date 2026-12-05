import { describe, expect, it } from 'vitest';
import { AppError } from '@hs/backend/src/common/errors/app-error.js';
import { NonRetryableError } from '@hs/backend/src/reliability/sqs/retry.js';

import { body, harness } from './support/harness.js';

describe('retry classification and storms', () => {
  it('makes exactly one handler attempt per receive and backs off further each time', async () => {
    let attempts = 0;
    const { service, queue } = harness({
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            attempts += 1;
            throw new Error('provider temporarily unavailable');
          },
        ],
      ],
      options: { visibilityTimeoutSeconds: 120 },
    });

    const delays: number[] = [];
    for (let receive = 1; receive <= 4; receive += 1) {
      const message = queue.send(body('quotes.expire_due', { eventId: 'evt-storm' }), {
        receiveCount: receive,
      });
      expect(await service.handleMessage(message)).toBe('retry_scheduled');
      delays.push(queue.visibilityChanges.at(-1)?.timeoutSeconds ?? 0);
      expect(attempts).toBe(receive);
    }

    expect(delays).toEqual([10, 20, 40, 80]);
    expect(queue.deleted).toEqual([]);
  });

  it('never exceeds the message visibility timeout', async () => {
    const { service, queue } = harness({
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            throw new Error('timeout');
          },
        ],
      ],
      options: { visibilityTimeoutSeconds: 15 },
    });

    const delays: number[] = [];
    for (let receive = 1; receive <= 3; receive += 1) {
      const message = queue.send(body('quotes.expire_due', { eventId: 'evt-cap' }), {
        receiveCount: receive,
      });
      await service.handleMessage(message);
      delays.push(queue.visibilityChanges.at(-1)?.timeoutSeconds ?? 0);
    }

    expect(delays).toEqual([10, 15, 15]);
  });

  it('does not retry a business rejection or an explicit non-retryable failure', async () => {
    const business = harness({
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            throw new AppError('INVALID_SCHEDULE', 'nothing is due', 422);
          },
        ],
      ],
    });
    const explicit = harness({
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            throw new NonRetryableError('event can never succeed');
          },
        ],
      ],
    });

    expect(await business.service.handleMessage(business.queue.send(body('quotes.expire_due')))).toBe(
      'redrive',
    );
    expect(await explicit.service.handleMessage(explicit.queue.send(body('quotes.expire_due')))).toBe(
      'redrive',
    );
    expect(business.logs.map((entry) => entry.event)).toContain('sqs.message_redrive');
    expect(explicit.logs.map((entry) => entry.event)).toContain('sqs.message_redrive');
  });

  it('treats an unexpected exception as transient rather than dropping work', async () => {
    const { service, queue } = harness({
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            throw new TypeError('cannot read properties of undefined');
          },
        ],
      ],
    });

    expect(await service.handleMessage(queue.send(body('quotes.expire_due')))).toBe('retry_scheduled');
    expect(queue.deleted).toEqual([]);
  });

  it('goes quiet on a queue that never yields messages', async () => {
    const { service, queue } = harness();

    expect(await service.pollOnce()).toBe(0);
    expect(await service.pollOnce()).toBe(0);
    expect(queue.receiveRequests[0]?.waitSeconds).toBe(0);
    expect(service.health().stats.received).toBe(0);
  });
});
