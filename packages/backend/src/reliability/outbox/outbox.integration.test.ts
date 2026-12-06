import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withTransaction } from '../../database/transaction.js';
import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { FakeClock } from '../testing/fake-clock.js';
import { OutboxRepository } from './outbox.repository.js';
import { OutboxService } from './outbox.service.js';

let temp: TempDatabase;
let repo: OutboxRepository;
let service: OutboxService;
let clock: FakeClock;

const START = new Date('2026-01-01T09:00:00.000Z');

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r07_outbox');
  repo = new OutboxRepository(temp.db);
  clock = new FakeClock(START);
  service = new OutboxService(repo, clock, { baseDelayMs: 1_000, maxDelayMs: 60_000 });
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

function event(overrides: Record<string, unknown> = {}) {
  return {
    eventType: 'booking.scheduled',
    aggregateType: 'booking',
    aggregateId: '11111111-1111-4111-8111-111111111111',
    payload: { bookingId: '11111111-1111-4111-8111-111111111111' },
    ...overrides,
  };
}

describe.skipIf(!databaseAvailable)('outbox', () => {
  it('enqueues atomically with the caller transaction and rolls back', async () => {
    await expect(
      withTransaction(temp.db, async (trx) => {
        await service.enqueue(event({ dedupeKey: 'rollback-1' }), trx);
        throw new Error('business failure');
      }),
    ).rejects.toThrow('business failure');
    expect(await service.pendingCount()).toBe(0);
  });

  it('treats a repeated dedupe key as one event', async () => {
    const first = await service.enqueue(event({ dedupeKey: 'dedupe-1' }));
    const second = await service.enqueue(event({ dedupeKey: 'dedupe-1' }));
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.id).toBe(first.id);
  });

  it('claims due work once and completes it by lease owner', async () => {
    const created = await service.enqueue(event({ dedupeKey: 'claim-1' }));
    const claimed = await service.claimDue({ owner: 'dispatcher-a', limit: 50 });
    const target = claimed.find((row) => row.id === created.id);
    expect(target?.attempts).toBe(1);

    // A second dispatcher cannot take a live lease.
    const second = await service.claimDue({ owner: 'dispatcher-b', limit: 50 });
    expect(second.some((row) => row.id === created.id)).toBe(false);

    expect(await service.complete({ id: created.id, owner: 'dispatcher-b', })).toBe(false);
    expect(await service.complete({ id: created.id, owner: 'dispatcher-a' })).toBe(true);
    const row = await service.findById(created.id);
    expect(row?.processedAt?.toISOString()).toBe(START.toISOString());
  });

  it('reclaims an event after the lease expires, as after a crash', async () => {
    const created = await service.enqueue(event({ dedupeKey: 'crash-1' }));
    const first = await service.claimDue({ owner: 'crashed-dispatcher', limit: 50, leaseMs: 5_000 });
    expect(first.some((row) => row.id === created.id)).toBe(true);

    clock.advance(4_999);
    const early = await service.claimDue({ owner: 'replacement', limit: 50 });
    expect(early.some((row) => row.id === created.id)).toBe(false);

    clock.advance(1);
    const reclaimed = await service.claimDue({ owner: 'replacement', limit: 50 });
    expect(reclaimed.some((row) => row.id === created.id)).toBe(true);
    expect(await service.complete({ id: created.id, owner: 'replacement' })).toBe(true);
  });

  it('backs off a failed attempt and abandons poison after max attempts', async () => {
    const created = await service.enqueue(event({ dedupeKey: 'poison-1', maxAttempts: 2 }));

    const firstClaim = await service.claimDue({ owner: 'worker-1', limit: 50 });
    expect(firstClaim.some((row) => row.id === created.id)).toBe(true);
    const firstFailure = await service.fail({ id: created.id, owner: 'worker-1' }, new Error('boom'));
    expect(firstFailure).toEqual({ recorded: true, abandoned: false });
    const afterFailure = await service.findById(created.id);
    expect(afterFailure?.availableAt.toISOString()).toBe(
      new Date(clock.now().getTime() + 1_000).toISOString(),
    );
    expect(afterFailure?.lastError).toBe('boom');

    // Not due yet.
    const immediate = await service.claimDue({ owner: 'worker-2', limit: 50 });
    expect(immediate.some((row) => row.id === created.id)).toBe(false);

    clock.advance(1_000);
    const secondClaim = await service.claimDue({ owner: 'worker-2', limit: 50 });
    expect(secondClaim.find((row) => row.id === created.id)?.attempts).toBe(2);
    const secondFailure = await service.fail({ id: created.id, owner: 'worker-2' }, new Error('still broken'));
    expect(secondFailure).toEqual({ recorded: true, abandoned: true });

    const poison = await service.findById(created.id);
    expect(poison?.abandonedAt?.toISOString()).toBe(clock.now().toISOString());
    clock.advance(60_000);
    const later = await service.claimDue({ owner: 'worker-3', limit: 50 });
    expect(later.some((row) => row.id === created.id)).toBe(false);
  });

  it('never hands the same row to two concurrent dispatchers', async () => {
    for (let i = 0; i < 10; i += 1) {
      await service.enqueue(
        event({ dedupeKey: `race-${i}`, aggregateId: `22222222-2222-4222-8222-22222222222${i}` }),
      );
    }
    const [a, b] = await Promise.all([
      service.claimDue({ owner: 'race-a', limit: 50 }),
      service.claimDue({ owner: 'race-b', limit: 50 }),
    ]);
    const ids = [...a, ...b].map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(10);
  });

  it('rejects malformed event types before touching the database', async () => {
    await expect(service.enqueue(event({ eventType: 'NotAnEvent' }))).rejects.toThrow(/event type/);
    await expect(service.enqueue(event({ aggregateType: 'Booking' }))).rejects.toThrow(/aggregate type/);
  });
});
