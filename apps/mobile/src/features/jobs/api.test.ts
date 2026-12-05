import { describe, expect, it } from 'vitest';
import type { HttpDeps } from '../catalog/http.js';
import { createJobsApi } from './api.js';
import { makeJob } from './testing.js';

interface Recorded {
  readonly url: string;
  readonly init: RequestInit;
}

function api(recorded: Recorded[]) {
  const deps: HttpDeps = {
    baseUrl: 'https://api.example.com',
    getToken: async () => 'token',
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      recorded.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify(makeJob()), { status: 200 });
    }) as typeof fetch,
  };
  return createJobsApi(deps);
}

function headersOf(call: Recorded | undefined): Record<string, string> {
  return (call?.init.headers ?? {}) as Record<string, string>;
}

describe('jobs API', () => {
  it('lists jobs with the cursor and status query', async () => {
    const recorded: Recorded[] = [];
    await api(recorded).listJobs({ cursor: 'abc', status: 'open' });
    const url = new URL(recorded[0]?.url ?? '');
    expect(url.pathname).toBe('/v1/jobs');
    expect(url.searchParams.get('cursor')).toBe('abc');
    expect(url.searchParams.get('status')).toBe('open');
    expect(recorded[0]?.init.method).toBe('GET');
  });

  it('creates a job with the Idempotency-Key header', async () => {
    const recorded: Recorded[] = [];
    const payload = {
      serviceId: '33333333-3333-4333-8333-333333333333',
      title: 'Fix a leaking kitchen tap',
      description: 'The cold tap under the kitchen sink drips constantly.',
      schedule: { startAt: '2030-01-02T09:00:00.000Z', endAt: null, flexibility: 'fixed' as const },
      location: {
        addressLine1: '1 Test Street',
        city: 'London',
        postcode: 'E1 6AN',
        latitude: 51.5,
        longitude: -0.12,
      },
    };
    await api(recorded).createJob(payload, 'k'.repeat(32));
    expect(recorded[0]?.init.method).toBe('POST');
    expect(recorded[0]?.init.body).toBe(JSON.stringify(payload));
    expect(headersOf(recorded[0])['Idempotency-Key']).toBe('k'.repeat(32));
  });

  it('cancels with the version and a key, and encodes the id', async () => {
    const recorded: Recorded[] = [];
    await api(recorded).cancelJob('a/b', { version: 2, reason: 'changed plans' }, 'x'.repeat(32));
    expect(recorded[0]?.url).toBe('https://api.example.com/v1/jobs/a%2Fb/cancel');
    expect(recorded[0]?.init.method).toBe('POST');
    expect(headersOf(recorded[0])['Idempotency-Key']).toBe('x'.repeat(32));
  });

  it('sends updates as PATCH without an idempotency key', async () => {
    const recorded: Recorded[] = [];
    await api(recorded).updateJob('1', { version: 3, title: 'New title' });
    expect(recorded[0]?.init.method).toBe('PATCH');
    expect(headersOf(recorded[0])['Idempotency-Key']).toBeUndefined();
  });
});
