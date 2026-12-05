import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '@hs/backend/src/database/__tests__/helpers.js';
import { SchedulerRepository } from '@hs/backend/src/reliability/scheduling/scheduler.repository.js';
import { SchedulerService } from '@hs/backend/src/reliability/scheduling/scheduler.service.js';
import { FakeClock } from '@hs/backend/src/reliability/testing/fake-clock.js';

let temp: TempDatabase;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r08c_lease');
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

const START = new Date('2026-06-01T10:00:00.000Z');
const LEASE_MS = 60_000;

describe.skipIf(!databaseAvailable)('scheduler lease expiry', () => {
  it('reclaims an action whose lease expired after a crash', async () => {
    const repo = new SchedulerRepository(temp.db);
    const clock = new FakeClock(START);
    const service = new SchedulerService(repo, clock, { baseDelayMs: 1_000, maxDelayMs: 60_000 });
    const action = await service.schedule({
      kind: 'quotes.expire_due',
      logicalKey: 'sweep-crash',
      aggregateType: 'quote',
      aggregateId: randomUUID(),
      dueAt: START,
    });

    const first = await repo.claimDue({
      now: clock.now(),
      owner: 'worker-a',
      limit: 1,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });
    expect(first).toHaveLength(1);
    expect(first[0]?.leaseOwner).toBe('worker-a');

    // A second instance must not steal a live lease.
    const blocked = await repo.claimDue({
      now: clock.now(),
      owner: 'worker-b',
      limit: 1,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });
    expect(blocked).toHaveLength(0);

    // worker-a disappears without completing; the lease expires.
    clock.advance(LEASE_MS + 1_000);
    const reclaimed = await repo.claimDue({
      now: clock.now(),
      owner: 'worker-b',
      limit: 1,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });

    expect(reclaimed).toHaveLength(1);
    expect(reclaimed[0]?.leaseOwner).toBe('worker-b');
    expect(reclaimed[0]?.attempts).toBe(2);

    // The crashed instance may still wake up: it must not complete the action.
    expect(await repo.markCompleted({ id: action.id, owner: 'worker-a', now: clock.now() })).toBe(false);
    expect(await repo.markCompleted({ id: action.id, owner: 'worker-b', now: clock.now() })).toBe(true);
  });

  it('does not reclaim a lease that is still valid', async () => {
    const repo = new SchedulerRepository(temp.db);
    const clock = new FakeClock(START);
    const service = new SchedulerService(repo, clock, { baseDelayMs: 1_000, maxDelayMs: 60_000 });
    await service.schedule({
      kind: 'quotes.expire_due',
      logicalKey: 'sweep-live',
      aggregateType: 'quote',
      aggregateId: randomUUID(),
      dueAt: START,
    });

    await repo.claimDue({
      now: clock.now(),
      owner: 'worker-a',
      limit: 1,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });
    clock.advance(LEASE_MS - 1_000);

    const competing = await repo.claimDue({
      now: clock.now(),
      owner: 'worker-b',
      limit: 1,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });

    expect(competing).toHaveLength(0);
  });

  it('keeps a completed action terminal when it is rescheduled', async () => {
    const repo = new SchedulerRepository(temp.db);
    const clock = new FakeClock(START);
    const service = new SchedulerService(repo, clock, { baseDelayMs: 1_000, maxDelayMs: 60_000 });
    const action = await service.schedule({
      kind: 'quotes.expire_due',
      logicalKey: 'sweep-complete',
      aggregateType: 'quote',
      aggregateId: randomUUID(),
      dueAt: START,
    });
    await repo.claimDue({
      now: clock.now(),
      owner: 'worker-a',
      limit: 1,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });
    expect(await repo.markCompleted({ id: action.id, owner: 'worker-a', now: clock.now() })).toBe(true);

    clock.advance(60_000);
    const rescheduled = await service.schedule({
      kind: 'quotes.expire_due',
      logicalKey: 'sweep-complete',
      aggregateType: 'quote',
      aggregateId: randomUUID(),
      dueAt: clock.now(),
    });

    expect(rescheduled.status).toBe('completed');
    const due = await repo.claimDue({
      now: clock.now(),
      owner: 'worker-b',
      limit: 10,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });
    // Other tests share this database, so assert on this action only.
    expect(due.some((row) => row.id === action.id)).toBe(false);
    expect((await repo.findById(action.id))?.status).toBe('completed');
  });

  it('records a failed attempt as pending work with a backoff, not as success', async () => {
    const repo = new SchedulerRepository(temp.db);
    const clock = new FakeClock(START);
    const service = new SchedulerService(repo, clock, { baseDelayMs: 1_000, maxDelayMs: 60_000 });
    await service.schedule({
      kind: 'quotes.expire_due',
      logicalKey: 'sweep-fail',
      aggregateType: 'quote',
      aggregateId: randomUUID(),
      dueAt: START,
    });

    const summary = await service.runDue({
      owner: 'worker-a',
      handlers: {
        'quotes.expire_due': async () => {
          throw new Error('sweep failed');
        },
      },
    });

    expect(summary).toEqual({ claimed: 1, completed: 0, retried: 1, failed: 0 });
    const row = await repo.findByKey('quotes.expire_due', 'sweep-fail');
    expect(row?.status).toBe('pending');
    expect(row?.leaseOwner).toBeNull();
    expect(row?.lastError).toContain('sweep failed');
    expect(row?.dueAt.getTime()).toBeGreaterThan(clock.now().getTime());

    // Nothing is due until the backoff expires, so a retry storm cannot start.
    const stillDue = await repo.claimDue({
      now: clock.now(),
      owner: 'worker-b',
      limit: 10,
      leaseUntil: new Date(clock.now().getTime() + LEASE_MS),
    });
    expect(stillDue).toEqual([]);
  });
});
