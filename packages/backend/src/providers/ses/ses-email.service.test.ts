import { describe, expect, it } from 'vitest';

import { SesEmailService, providerErrorName, type SesEmailClient } from './ses-email.service.js';

const MESSAGE = {
  to: 'customer@example.test',
  subject: 'Booking confirmed',
  text: 'Your booking is on the schedule.',
  notificationId: '22222222-2222-4222-8222-222222222222',
};

function clientThat(error: unknown): SesEmailClient {
  return {
    async send() {
      throw error;
    },
  };
}

describe('SesEmailService', () => {
  it('returns the SES message id', async () => {
    const client: SesEmailClient = { send: async () => ({ messageId: 'ses-1' }) };
    const result = await new SesEmailService(client).send(MESSAGE);
    expect(result).toEqual({ ok: true, providerMessageId: 'ses-1' });
  });

  it('reports an unconfigured provider as retryable', async () => {
    const result = await new SesEmailService(null).send(MESSAGE);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.retryable).toBe(true);
  });

  it('treats MessageRejected as permanent and throttling as transient', async () => {
    const rejected = await new SesEmailService(
      clientThat(Object.assign(new Error('rejected'), { name: 'MessageRejected' })),
    ).send(MESSAGE);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.failure.retryable).toBe(false);

    const throttled = await new SesEmailService(
      clientThat(Object.assign(new Error('slow down'), { name: 'TooManyRequestsException' })),
    ).send(MESSAGE);
    expect(throttled.ok).toBe(false);
    if (!throttled.ok) expect(throttled.failure.retryable).toBe(true);
  });

  it('never echoes the recipient or the provider body in the result', async () => {
    const error = Object.assign(new Error('customer@example.test bounced'), { name: 'MessageRejected' });
    const result = await new SesEmailService(clientThat(error)).send(MESSAGE);
    expect(JSON.stringify(result)).not.toContain('customer@example.test');
    expect(JSON.stringify(result)).not.toContain('bounced');
  });

  it('reads an AWS-style error name safely', () => {
    expect(providerErrorName({ name: 'ValidationException' })).toBe('ValidationException');
    expect(providerErrorName({ Code: 'Throttling' })).toBe('Throttling');
    expect(providerErrorName('boom')).toBe('SesError');
  });
});
