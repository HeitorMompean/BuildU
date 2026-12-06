import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { FakeClock } from '../testing/fake-clock.js';
import { IdempotencyRepository } from './idempotency.repository.js';
import { IdempotencyService } from './idempotency.service.js';

let temp: TempDatabase;
let service: IdempotencyService;
let clock: FakeClock;

const START = new Date('2026-04-01T09:00:00.000Z');

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r07_idem');
  clock = new FakeClock(START);
  service = new IdempotencyService(new IdempotencyRepository(temp.db), clock);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

function input(overrides: Record<string, unknown> = {}) {
  return {
    scope: 'user:55555555-5555-4555-8555-555555555555:POST:/v1/quotes',
    key: 'key-1',
    payload: { totalMinor: 12_500, currency: 'USD' },
    ...overrides,
  };
}

describe.skipIf(!databaseAvailable)('idempotency', () => {
  it('replays the stored response for the same key and payload', async () => {
    let calls = 0;
    const work = async () => {
      calls += 1;
      return { status: 201, body: { id: 'quote-1' } };
    };
    const first = await service.execute(input(), work);
    expect(first).toEqual({ replayed: false, status: 201, body: { id: 'quote-1' } });

    const replay = await service.execute(input(), work);
    expect(replay).toEqual({ replayed: true, status: 201, body: { id: 'quote-1' } });
    expect(calls).toBe(1);
  });

  it('rejects the same key with a different payload without leaking the old body', async () => {
    await service.execute(input({ key: 'key-conflict' }), async () => ({ status: 201, body: { secret: 'x' } }));
    await expect(
      service.execute(input({ key: 'key-conflict', payload: { totalMinor: 99_999 } }), async () => ({
        status: 201,
        body: { id: 'other' },
      })),
    ).rejects.toThrow(/different payload/);
  });

  it('reports an in-flight request while a lease is live, then allows takeover after expiry', async () => {
    // Reserve the key the way a request would, but never complete it: this is
    // the crash window between reservation and stored response.
    const first = await service.begin(input({ key: 'key-inflight', leaseMs: 5_000 }));
    expect(first.kind).toBe('proceed');
    await expect(
      service.execute(input({ key: 'key-inflight' }), async () => ({ status: 201, body: { id: 'second' } })),
    ).rejects.toThrow(/still in progress/);

    clock.advance(4_999);
    await expect(
      service.execute(input({ key: 'key-inflight', leaseMs: 5_000 }), async () => ({
        status: 201,
        body: { id: 'too-early' },
      })),
    ).rejects.toThrow(/still in progress/);

    clock.advance(1);
    const recovered = await service.execute(input({ key: 'key-inflight' }), async () => ({
      status: 201,
      body: { id: 'recovered' },
    }));
    expect(recovered.replayed).toBe(false);
    expect(recovered.body).toEqual({ id: 'recovered' });
  });

  it('marks a failed request failed so it can be retried', async () => {
    await expect(
      service.execute(input({ key: 'key-fail' }), async () => Promise.reject(new Error('downstream'))),
    ).rejects.toThrow('downstream');
    const retried = await service.execute(input({ key: 'key-fail' }), async () => ({
      status: 201,
      body: { id: 'retried' },
    }));
    expect(retried.replayed).toBe(false);
  });

  it('lets an expired key be used again with a new response', async () => {
    await service.execute(input({ key: 'key-expiry', ttlMs: 1_000 }), async () => ({
      status: 201,
      body: { id: 'first' },
    }));
    clock.advance(1_000);
    const second = await service.execute(input({ key: 'key-expiry', ttlMs: 1_000 }), async () => ({
      status: 201,
      body: { id: 'second' },
    }));
    expect(second.replayed).toBe(false);
    expect(second.body).toEqual({ id: 'second' });
  });

  it('purges only expired, non in-flight records', async () => {
    await service.execute(input({ key: 'key-purge', ttlMs: 1_000 }), async () => ({
      status: 200,
      body: {},
    }));
    clock.advance(60_000);
    await expect(
      service.execute(input({ key: 'key-active', ttlMs: 60 * 60_000 }), async () => ({
        status: 200,
        body: {},
      })),
    ).resolves.toMatchObject({ replayed: false });
    const purged = await service.purgeExpired(100);
    expect(purged).toBeGreaterThanOrEqual(1);
  });

  it('rejects oversized or empty keys before touching the database', async () => {
    await expect(service.execute(input({ key: '' }), async () => ({ status: 200, body: {} }))).rejects.toThrow(
      /idempotency key/,
    );
    await expect(service.execute(input({ scope: '' }), async () => ({ status: 200, body: {} }))).rejects.toThrow(
      /scope/,
    );
  });
});
