import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { FakeClock } from '../testing/fake-clock.js';
import { SchedulerRepository } from './scheduler.repository.js';
import { SchedulerService } from './scheduler.service.js';

let temp: TempDatabase;
let repo: SchedulerRepository;
let service: SchedulerService;
let clock: FakeClock;

const START = new Date('2026-02-01T09:00:00.000Z');

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r07_sched');
  repo = new SchedulerRepository(temp.db);
  clock = new FakeClock(START);
  service = new SchedulerService(repo, clock, { baseDelayMs: 1_000, maxDelayMs: 60_000 });
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

function request(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'job.expire',
    logicalKey: 'job-1',
    aggregateType: 'job',
    aggregateId: '33333333-3333-4333-8333-333333333333',
    dueAt: new Date(START.getTime() - 1),
    payload: { jobId: 'job-1' },
    ...overrides,
  };
}

describe.skipIf(!databaseAvailable)('scheduler', () => {
  it('keeps one action per kind and logical key, rescheduling pending work', async () => {
    const first = await service.schedule(request({ dueAt: new Date(START.getTime() + 60_000) }));
    const second = await service.schedule(request({ dueAt: new Date(START.getTime() - 1) }));
    expect(second.id).toBe(first.id);
    expect(second.attempts).toBe(0);

    const due = await service.dueCount();
    expect(due).toBe(1);
    await service.cancel('job.expire', 'job-1');
  });

  it('does not run before due_at', async () => {
    const action = await service.schedule(
      request({ kind: 'job.expire', logicalKey: 'future', dueAt: new Date(START.getTime() + 60_000) }),
    );
    await service.runDue({ owner: 'scan-1', handlers: { 'job.expire': async () => undefined } });
    const stored = await service.findById(action.id);
    expect(stored?.status).toBe('pending');
    expect(stored?.attempts).toBe(0);
  });

  it('runs a due action once and records completion', async () => {
    const action = await service.schedule(request({ kind: 'job.expire', logicalKey: 'run-once' }));
    const calls: string[] = [];
    const result = await service.runDue({
      owner: 'scan-1',
      handlers: {
        'job.expire': async (row) => {
          calls.push(row.id);
        },
      },
    });
    expect(calls).toEqual([action.id]);
    expect(result.completed).toBeGreaterThanOrEqual(1);
    const stored = await service.findById(action.id);
    expect(stored?.status).toBe('completed');
    expect(stored?.completedAt?.toISOString()).toBe(START.toISOString());

    // Completed is terminal: a duplicate schedule does not resurrect it.
    const again = await service.schedule(request({ kind: 'job.expire', logicalKey: 'run-once' }));
    expect(again.status).toBe('completed');
  });

  it('retries a failing handler with backoff and fails terminally after max_attempts', async () => {
    const action = await service.schedule(
      request({ kind: 'job.expire', logicalKey: 'retry-once', maxAttempts: 2 }),
    );
    const failing = { 'job.expire': async () => Promise.reject(new Error('handler failed')) };

    const first = await service.runDue({ owner: 'scan-1', handlers: failing });
    expect(first.retried).toBe(1);
    let stored = await service.findById(action.id);
    expect(stored?.status).toBe('pending');
    expect(stored?.attempts).toBe(1);

    clock.advance(999);
    expect((await service.runDue({ owner: 'scan-1', handlers: failing })).claimed).toBe(0);
    clock.advance(1);
    const second = await service.runDue({ owner: 'scan-2', handlers: failing });
    expect(second.failed).toBe(1);
    stored = await service.findById(action.id);
    expect(stored?.status).toBe('failed');
    expect(stored?.failedAt?.toISOString()).toBe(clock.now().toISOString());
    expect(stored?.lastError).toBe('handler failed');
  });

  it('treats an unknown kind as a retryable failure instead of dropping it', async () => {
    const action = await service.schedule(request({ kind: 'job.expire', logicalKey: 'unknown-kind', maxAttempts: 1 }));
    const result = await service.runDue({ owner: 'scan-1', handlers: {} });
    expect(result.failed).toBe(1);
    const stored = await service.findById(action.id);
    expect(stored?.status).toBe('failed');
    expect(stored?.lastError).toContain('no handler registered');
  });

  it('reclaims an expired lease after a crash', async () => {
    const action = await service.schedule(request({ kind: 'job.expire', logicalKey: 'crash-lease' }));

    // Simulate a dispatcher that claimed the row and then died before running
    // or releasing it: the lease is held, the status is still pending.
    const crashed = await sql`
      UPDATE scheduled_actions
      SET lease_owner = 'dead-worker',
          lease_expires_at = ${new Date(clock.now().getTime() + 5_000)},
          attempts = attempts + 1
      WHERE id = ${action.id}
    `.execute(temp.db);
    expect(crashed.numAffectedRows).toBe(1n);

    const early = await service.runDue({ owner: 'replacement', handlers: { 'job.expire': async () => undefined } });
    expect(early.claimed).toBe(0);
    clock.advance(5_000);
    const reclaimed = await service.runDue({ owner: 'replacement', handlers: { 'job.expire': async () => undefined } });
    expect(reclaimed.claimed).toBe(1);
    expect((await service.findById(action.id))?.status).toBe('completed');
  });

  it('lets concurrent scans share the due set without overlap', async () => {
    for (let i = 0; i < 6; i += 1) {
      await service.schedule(
        request({
          kind: 'booking.reminder',
          logicalKey: `race-${i}`,
          aggregateId: `44444444-4444-4444-8444-44444444444${i}`,
        }),
      );
    }
    const handlers = { 'booking.reminder': async () => undefined };
    const [a, b] = await Promise.all([
      service.runDue({ owner: 'scan-a', limit: 50, handlers }),
      service.runDue({ owner: 'scan-b', limit: 50, handlers }),
    ]);
    expect(a.claimed + b.claimed).toBe(6);
    expect(a.completed + b.completed).toBe(6);
  });

  it('cancels pending work and leaves terminal work alone', async () => {
    const action = await service.schedule(request({ kind: 'job.expire', logicalKey: 'cancel-me' }));
    expect(await service.cancel('job.expire', 'cancel-me')).toBe(true);
    expect((await service.findById(action.id))?.status).toBe('cancelled');
    expect(await service.cancel('job.expire', 'cancel-me')).toBe(false);
    expect((await service.runDue({ owner: 'scan-1', handlers: {} })).claimed).toBe(0);
  });
});
