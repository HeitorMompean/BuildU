import { describe, expect, it } from 'vitest';

import { body, harness } from './support/harness.js';

const PAYLOAD = {
  email: 'alice@example.test',
  phone: '+15550100',
  address: '10 Downing Street',
  card: '4111111111111111',
  token: 'placeholder-token-do-not-log',
  note: 'the gate code is 1234',
};

describe('log redaction and correlation', () => {
  it('logs identity and correlation but never the payload', async () => {
    const { service, queue, logs } = harness();
    const serialized = body('quotes.expire_due', {
      eventId: 'evt-redact',
      correlationId: 'corr-redact',
      requestId: 'req-redact',
      payload: PAYLOAD,
    });

    const disposition = await service.handleMessage(
      queue.send(serialized, { messageId: 'msg-redact' }),
    );
    expect(disposition).toBe('deleted');

    const text = JSON.stringify(logs);
    expect(text).toContain('evt-redact');
    expect(text).toContain('corr-redact');
    expect(text).toContain('req-redact');
    expect(text).toContain('msg-redact');
    expect(text).toContain('sqs.message_processed');

    for (const sensitive of Object.values(PAYLOAD)) {
      expect(text).not.toContain(String(sensitive));
    }
    expect(text).not.toContain(serialized);
    expect(text).not.toContain('"payload"');
  });

  it('logs failures with a bounded error and no body', async () => {
    const longMessage = `handler exploded: ${'x'.repeat(2_000)}`;
    const { service, queue, logs } = harness({
      handlers: [
        [
          'quotes.expire_due',
          async () => {
            throw new Error(longMessage);
          },
        ],
      ],
    });

    await service.handleMessage(queue.send(body('quotes.expire_due', { payload: PAYLOAD })));

    const text = JSON.stringify(logs);
    expect(text).not.toContain('placeholder-token-do-not-log');
    expect(text).not.toContain('10 Downing Street');

    const failure = logs.find((entry) => entry.event === 'sqs.handler_failed');
    expect(failure).toBeDefined();
    expect(String(failure?.error).length).toBeLessThanOrEqual(500);
    expect(failure?.eventId).toBe('evt-1');
    expect(failure?.correlationId).toBe('evt-1');
  });

  it('does not echo an unrecognized event type body', async () => {
    const { service, queue, logs } = harness();

    await service.handleMessage(
      queue.send(body('payments.capture', { payload: PAYLOAD, aggregateType: 'payment' })),
    );

    const text = JSON.stringify(logs);
    expect(text).toContain('payments.capture');
    expect(text).not.toContain('4111111111111111');
    expect(text).not.toContain('alice@example.test');
  });
});
