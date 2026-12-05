import { describe, expect, it } from 'vitest';
import { ApiRequestError, isRetryableStatus, requestJson, type HttpDeps } from './http.js';

interface Recorded {
  readonly url: string;
  readonly init: RequestInit;
}

function deps(response: () => Response, recorded: Recorded[] = [], token: string | null = 'token-1'): HttpDeps {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    recorded.push({ url: String(input), init: init ?? {} });
    return response();
  }) as typeof fetch;
  return { baseUrl: 'https://api.example.com/', getToken: async () => token, fetchImpl };
}

describe('requestJson', () => {
  it('joins the base URL, adds auth, JSON and idempotency headers', async () => {
    const recorded: Recorded[] = [];
    const body = await requestJson<{ ok: boolean }>(
      deps(() => new Response(JSON.stringify({ ok: true }), { status: 200 }), recorded),
      '/v1/jobs',
      { method: 'POST', body: { title: 'x' }, idempotencyKey: 'k'.repeat(16), query: { limit: 10 } },
    );
    expect(body).toEqual({ ok: true });
    const call = recorded[0];
    expect(call?.url).toBe('https://api.example.com/v1/jobs?limit=10');
    expect(call?.init.method).toBe('POST');
    expect(call?.init.body).toBe(JSON.stringify({ title: 'x' }));
    const headers = call?.init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer token-1');
    expect(headers['Idempotency-Key']).toBe('k'.repeat(16));
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('omits the Authorization header when there is no session', async () => {
    const recorded: Recorded[] = [];
    await requestJson(deps(() => new Response('{}', { status: 200 }), recorded, null), '/v1/jobs', {
      method: 'GET',
    });
    const headers = recorded[0]?.init.headers as Record<string, string>;
    expect(headers['Authorization']).toBeUndefined();
  });

  it('turns an error body into a typed ApiRequestError', async () => {
    const error = await requestJson(
      deps(
        () =>
          new Response(JSON.stringify({ code: 'JOB_NOT_EDITABLE', message: 'no', requestId: 'r1' }), {
            status: 409,
          }),
      ),
      '/v1/jobs/1',
      { method: 'PATCH' },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    const apiError = error as ApiRequestError;
    expect(apiError.status).toBe(409);
    expect(apiError.code).toBe('JOB_NOT_EDITABLE');
    expect(apiError.requestId).toBe('r1');
    expect(apiError.retryable).toBe(false);
  });

  it('treats a network rejection as status 0 and retryable', async () => {
    const fetchImpl = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const error = await requestJson(
      { baseUrl: 'https://api.example.com', getToken: async () => null, fetchImpl },
      '/v1/jobs',
      { method: 'GET' },
    ).catch((caught: unknown) => caught);
    expect((error as ApiRequestError).status).toBe(0);
    expect((error as ApiRequestError).retryable).toBe(true);
  });

  it('tolerates a non-JSON error body', async () => {
    const error = await requestJson(deps(() => new Response('<html>bad gateway</html>', { status: 502 })), '/v1/jobs', {
      method: 'GET',
    }).catch((caught: unknown) => caught);
    expect((error as ApiRequestError).code).toBe('HTTP_502');
    expect((error as ApiRequestError).retryable).toBe(true);
  });
});

describe('isRetryableStatus', () => {
  it('retries transport, throttling, and server failures only', () => {
    expect([0, 429, 500, 503].every(isRetryableStatus)).toBe(true);
    expect([400, 401, 403, 404, 409, 422].some(isRetryableStatus)).toBe(false);
  });
});
