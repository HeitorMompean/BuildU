import { describe, expect, it, vi } from 'vitest';

import { ExpoPushService, type ExpoHttp } from './expo-push.service.js';

const TOKEN = 'ExponentPushToken[abcdefghijklmnopqrstuv]';
const MESSAGE = {
  token: TOKEN,
  title: 'Booking confirmed',
  body: 'Your booking is on the schedule.',
  deepLink: '/bookings/11111111-1111-4111-8111-111111111111',
  notificationId: '22222222-2222-4222-8222-222222222222',
  deviceId: '33333333-3333-4333-8333-333333333333',
};

function httpReturning(status: number, body: unknown): { http: ExpoHttp; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const http: ExpoHttp = async (url, init) => {
    calls.push([url, init]);
    return { status, json: async () => body };
  };
  return { http, calls };
}

describe('ExpoPushService', () => {
  it('returns the Expo ticket id on success', async () => {
    const { http, calls } = httpReturning(200, { data: [{ status: 'ok', id: 'ticket-1' }] });
    const result = await new ExpoPushService(http).send(MESSAGE);
    expect(result).toEqual({ ok: true, providerMessageId: 'ticket-1' });
    expect(String(calls[0]?.[0])).toContain('exp.host');
  });

  it('sends identifiers only, never the token in the body', async () => {
    const { http, calls } = httpReturning(200, { data: [{ status: 'ok', id: 'ticket-1' }] });
    await new ExpoPushService(http).send(MESSAGE);
    const body = String((calls[0]?.[1] as { body: string }).body);
    const parsed = JSON.parse(body) as { to: string; data: Record<string, unknown> };
    expect(parsed.to).toBe(TOKEN);
    expect(Object.keys(parsed.data).sort()).toEqual(['deepLink', 'deviceId', 'notificationId']);
  });

  it('treats DeviceNotRegistered as permanent', async () => {
    const { http } = httpReturning(200, {
      data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }],
    });
    const result = await new ExpoPushService(http).send(MESSAGE);
    expect(result).toEqual({
      ok: false,
      failure: expect.objectContaining({ code: 'DeviceNotRegistered', retryable: false }),
    });
  });

  it('retries rate limits, server errors and network failures', async () => {
    for (const { http } of [httpReturning(429, {}), httpReturning(503, {})]) {
      const result = await new ExpoPushService(http).send(MESSAGE);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.failure.retryable).toBe(true);
    }
    const unreachable: ExpoHttp = async () => {
      throw new Error('ECONNRESET');
    };
    const result = await new ExpoPushService(unreachable).send(MESSAGE);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.failure.retryable).toBe(true);
      expect(result.failure.message).not.toContain('ECONNRESET');
    }
  });

  it('rejects a malformed token without calling the provider', async () => {
    const send = vi.fn();
    const http: ExpoHttp = async (url, init) => {
      send(url, init);
      return { status: 200, json: async () => ({}) };
    };
    const result = await new ExpoPushService(http).send({ ...MESSAGE, token: 'not-a-token' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.retryable).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('does not leak the token in any failure message', async () => {
    const { http } = httpReturning(400, {});
    const result = await new ExpoPushService(http).send(MESSAGE);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });
});
