import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '../catalog/http.js';
import { emptyDraft, type JobDraft } from './draft.js';
import { SubmissionGuard } from './idempotency.js';
import { cancelJob, submitDraft } from './submit.js';
import { makeJob } from './testing.js';

const NOW = Date.parse('2026-12-05T00:00:00.000Z');

function draft(overrides: Partial<JobDraft> = {}): JobDraft {
  return {
    ...emptyDraft(),
    serviceId: '33333333-3333-4333-8333-333333333333',
    serviceName: 'Leak repair',
    title: 'Fix a leaking kitchen tap',
    description: 'The cold tap under the kitchen sink drips constantly.',
    startAt: '2030-01-02T09:00',
    location: {
      addressLine1: '1 Test Street',
      city: 'London',
      postcode: 'E1 6AN',
      latitude: 51.5,
      longitude: -0.12,
    },
    ...overrides,
  };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('submitDraft', () => {
  it('reports validation errors without calling the API', async () => {
    let calls = 0;
    const outcome = await submitDraft({
      draft: emptyDraft(),
      questions: [],
      api: {
        createJob: async () => {
          calls += 1;
          return makeJob();
        },
      },
      guard: new SubmissionGuard(),
      now: NOW,
    });
    expect(outcome.kind).toBe('invalid');
    expect(calls).toBe(0);
  });

  it('submits once, then blocks a duplicate tap while in flight', async () => {
    const pending = deferred<ReturnType<typeof makeJob>>();
    const guard = new SubmissionGuard(() => 'a'.repeat(32));
    const api = { createJob: () => pending.promise };

    const first = submitDraft({ draft: draft(), questions: [], api, guard, now: NOW });
    const duplicate = await submitDraft({ draft: draft(), questions: [], api, guard, now: NOW });
    expect(duplicate.kind).toBe('blocked');

    const job = makeJob();
    pending.resolve(job);
    expect((await first).kind).toBe('submitted');
  });

  it('reuses the same idempotency key when retrying a transport failure', async () => {
    const keys: string[] = [];
    let attempt = 0;
    const guard = new SubmissionGuard(() => 'b'.repeat(32));
    const api = {
      createJob: async (_payload: unknown, key: string) => {
        keys.push(key);
        attempt += 1;
        if (attempt === 1) throw new ApiRequestError(0, 'NETWORK_UNAVAILABLE', null, null, true);
        return makeJob();
      },
    };

    const first = await submitDraft({ draft: draft(), questions: [], api, guard, now: NOW });
    expect(first.kind).toBe('failed');
    expect(guard.inFlight).toBe(false);

    const second = await submitDraft({ draft: draft(), questions: [], api, guard, now: NOW });
    expect(second.kind).toBe('submitted');
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('resets the key after a 409 so a changed draft gets a new key', async () => {
    const keys: string[] = [];
    let attempt = 0;
    let created = 0;
    const guard = new SubmissionGuard(() => {
      created += 1;
      return `${created}`.padStart(32, '0');
    });
    const api = {
      createJob: async (_payload: unknown, key: string) => {
        keys.push(key);
        attempt += 1;
        if (attempt === 1) throw new ApiRequestError(409, 'JOB_CONFLICT', null, null, false);
        return makeJob();
      },
    };

    const first = await submitDraft({ draft: draft(), questions: [], api, guard, now: NOW });
    expect(first.kind).toBe('failed');
    const second = await submitDraft({ draft: draft(), questions: [], api, guard, now: NOW });
    expect(second.kind).toBe('submitted');
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe('cancelJob', () => {
  it('requires a short reason before calling the API', async () => {
    let calls = 0;
    const outcome = await cancelJob({
      api: {
        cancelJob: async () => {
          calls += 1;
          return makeJob({ status: 'cancelled' });
        },
      },
      job: { id: 'abc', version: 3 },
      reason: 'x',
      guard: new SubmissionGuard(),
    });
    expect(outcome.kind).toBe('invalid');
    expect(calls).toBe(0);
  });

  it('sends the loaded version and trims the reason', async () => {
    let sent: unknown = null;
    const outcome = await cancelJob({
      api: {
        cancelJob: async (_id: string, payload: unknown) => {
          sent = payload;
          return makeJob({ status: 'cancelled' });
        },
      },
      job: { id: 'abc', version: 3 },
      reason: '  found another worker  ',
      guard: new SubmissionGuard(),
    });
    expect(outcome.kind).toBe('cancelled');
    expect(sent).toEqual({ version: 3, reason: 'found another worker' });
  });
});
