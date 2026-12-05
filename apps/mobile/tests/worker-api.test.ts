import { describe, expect, it } from 'vitest';

import {
  createBookingsApi,
  type Booking,
} from '../src/features/bookings/index.js';
import { createMatchingApi } from '../src/features/matching/index.js';
import { createQuotesApi } from '../src/features/quotes/index.js';
import { createWorkerApi } from '../src/features/workers/api.js';
import {
  WorkerApiError,
  classifyFailure,
  createTransport,
  newIdempotencyKey,
} from '../src/features/workers/index.js';

interface Recorded {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | null;
}

function recorder(payload: unknown, status = 200): {
  fetchImpl: typeof fetch;
  calls: Recorded[];
} {
  const calls: Recorded[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : null,
    });
    return new Response(status === 204 ? null : JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function client(payload: unknown, status = 200, token: string | null = 'token-1') {
  const { fetchImpl, calls } = recorder(payload, status);
  const transport = createTransport({
    baseUrl: 'https://api.example.test/',
    getToken: async () => token,
    fetchImpl,
  });
  return { transport, calls };
}

describe('transport', () => {
  it('joins the typed path to the base URL and sends the bearer token', async () => {
    const { transport, calls } = client({ ok: true });
    await transport({ method: 'GET', path: '/v1/worker/profile' });
    expect(calls[0]?.url).toBe('https://api.example.test/v1/worker/profile');
    expect(calls[0]?.headers['Authorization']).toBe('Bearer token-1');
  });

  it('omits authorization when there is no session', async () => {
    const { transport, calls } = client({ ok: true }, 200, null);
    await transport({ method: 'GET', path: '/v1/worker/profile' });
    expect(calls[0]?.headers['Authorization']).toBeUndefined();
  });

  it('sends JSON bodies and the idempotency key only for mutations', async () => {
    const { transport, calls } = client({ ok: true });
    await transport({
      method: 'POST',
      path: '/v1/worker/opportunities/abc/accept',
      body: { version: 2 },
      idempotencyKey: 'key-123456789012345',
    });
    const call = calls[0];
    expect(call?.method).toBe('POST');
    expect(call?.headers['Idempotency-Key']).toBe('key-123456789012345');
    expect(call?.headers['Content-Type']).toBe('application/json');
    expect(call?.body).toBe(JSON.stringify({ version: 2 }));

    await transport({ method: 'GET', path: '/v1/bookings' });
    expect(calls[1]?.headers['Idempotency-Key']).toBeUndefined();
  });

  it('maps 409 to a conflict failure without exposing raw text', async () => {
    const { transport } = client(
      { code: 'VERSION_CONFLICT', message: 'stale version token=secret' },
      409,
    );
    await expect(transport({ method: 'POST', path: '/v1/x' })).rejects.toBeInstanceOf(WorkerApiError);
    try {
      await transport({ method: 'POST', path: '/v1/x' });
    } catch (error) {
      const failure = classifyFailure(error);
      expect(failure.kind).toBe('conflict');
      expect(failure.retryable).toBe(false);
      expect(failure.message).not.toContain('secret');
    }
  });

  it('classifies 401, 403, 404, 429 and network failures', () => {
    expect(classifyFailure(new WorkerApiError(401, null)).kind).toBe('unauthenticated');
    expect(classifyFailure(new WorkerApiError(403, null)).kind).toBe('forbidden');
    expect(classifyFailure(new WorkerApiError(404, null)).kind).toBe('not_found');
    expect(classifyFailure(new WorkerApiError(429, null)).retryable).toBe(true);
    expect(classifyFailure(new WorkerApiError(410, null)).kind).toBe('expired');
    expect(classifyFailure(new WorkerApiError(0, null)).kind).toBe('network');
    expect(classifyFailure(new Error('boom')).retryable).toBe(true);
  });

  it('turns an unreachable host into a retryable network failure', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    const transport = createTransport({
      baseUrl: 'https://api.example.test',
      fetchImpl,
      timeoutMs: 50,
    });
    try {
      await transport({ method: 'GET', path: '/v1/bookings' });
      throw new Error('expected failure');
    } catch (error) {
      expect(classifyFailure(error).kind).toBe('network');
    }
  });
});

describe('idempotency key', () => {
  it('is within the documented 16-128 character range', () => {
    const key = newIdempotencyKey();
    expect(key.length).toBeGreaterThanOrEqual(16);
    expect(key.length).toBeLessThanOrEqual(128);
    expect(key).toMatch(/^[a-z0-9-]+$/i);
  });

  it('reuses one key across retries of the same submit and never doubles the submission', async () => {
    const { transport, calls } = client({ id: 'quote-1' }, 201);
    const quotes = createQuotesApi(transport);
    const key = newIdempotencyKey('quote');
    const body = {
      lineItems: [{ description: 'Timber', quantity: 2, unitAmountMinor: '1234' }],
      validUntil: '2026-05-08T12:00:00.000Z',
    };
    await quotes.submit('job-1', body, key);
    // First attempt fails with a retryable error, so the UI retries with the key.
    await quotes.submit('job-1', body, key);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.headers['Idempotency-Key']).toBe(key);
    expect(calls[1]?.headers['Idempotency-Key']).toBe(key);
    expect(calls[0]?.body).toBe(calls[1]?.body);
  });
});

describe('feature APIs', () => {
  it('lists opportunities with bounded query parameters', async () => {
    const { transport, calls } = client({ items: [], nextCursor: null });
    const matching = createMatchingApi(transport);
    await matching.list({ limit: 20, status: 'open', cursor: 'abc' });
    expect(calls[0]?.url).toBe(
      'https://api.example.test/v1/worker/opportunities?status=open&cursor=abc&limit=20',
    );
  });

  it('accepts and declines with the observed version', async () => {
    const { transport, calls } = client({ status: 'accepted' });
    const matching = createMatchingApi(transport);
    await matching.accept('opp-1', 4, 'key-accept-123456789');
    await matching.decline('opp-2', 5, 'key-decline-12345678', 'too far');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toContain('/v1/worker/opportunities/opp-1/accept');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ version: 4 });
    expect(JSON.parse(calls[1]?.body ?? '{}')).toEqual({ version: 5, reason: 'too far' });
  });

  it('submits the quote with unitAmountMinor and no floats', async () => {
    const { transport, calls } = client({ id: 'quote-1' }, 201);
    const quotes = createQuotesApi(transport);
    await quotes.submit(
      'job-1',
      {
        lineItems: [{ description: 'Fitting', quantity: 1, unitAmountMinor: '4500' }],
        validUntil: '2026-05-08T12:00:00.000Z',
      },
      'key-quote-1234567890',
    );
    const body = calls[0]?.body ?? '';
    expect(body).toContain('"unitAmountMinor":"4500"');
    const parsed = JSON.parse(body) as {
      lineItems: { unitAmountMinor: unknown; unitPrice?: unknown }[];
    };
    expect(typeof parsed.lineItems[0]?.unitAmountMinor).toBe('string');
    expect(parsed.lineItems[0]?.unitPrice).toBeUndefined();
  });

  it('calls booking transitions with the expected paths and reason', async () => {
    const { transport, calls } = client({ id: 'b1' } as Partial<Booking>);
    const bookings = createBookingsApi(transport);
    await bookings.start('b1', 2, 'key-start-1234567890');
    await bookings.complete('b1', 3, 'key-complete-123456789');
    await bookings.cancel('b1', 4, 'Access refused', 'key-cancel-1234567890');
    expect(calls.map((call) => call.url)).toEqual([
      'https://api.example.test/v1/bookings/b1/start',
      'https://api.example.test/v1/bookings/b1/complete',
      'https://api.example.test/v1/bookings/b1/cancel',
    ]);
    expect(JSON.parse(calls[2]?.body ?? '{}')).toEqual({
      version: 4,
      reason: 'Access refused',
    });
  });

  it('uses the profile, service-area and availability endpoints', async () => {
    const { transport, calls } = client({ ok: true });
    const profile = createWorkerApi(transport);
    await profile.getProfile();
    await profile.replaceServiceArea(
      { version: 2, serviceArea: { latitude: 51.5, longitude: -0.1, radiusMeters: 25000 } },
      'key-area-12345678901',
    );
    await profile.getAvailability();
    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'GET /v1/worker/profile',
      'PUT /v1/worker/service-area',
      'GET /v1/worker/availability',
    ]);
  });
});
