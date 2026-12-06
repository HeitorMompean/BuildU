import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from 'kysely';

import {
  createTempDatabase,
  databaseAvailable,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { FakeClock } from '../testing/fake-clock.js';
import { InboxRepository } from './inbox.repository.js';
import { InboxService } from './inbox.service.js';

let temp: TempDatabase;
let repo: InboxRepository;
let service: InboxService;
let clock: FakeClock;

const START = new Date('2026-03-01T09:00:00.000Z');

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r07_inbox');
  repo = new InboxRepository(temp.db);
  clock = new FakeClock(START);
  service = new InboxService(repo, clock);
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('inbox', () => {
  it('processes a message once and ignores a duplicate delivery', async () => {
    let calls = 0;
    const handler = async () => {
      calls += 1;
    };
    const first = await service.deliver({ consumer: 'notifications', messageKey: 'msg-1', handler });
    expect(first.status).toBe('processed');
    const second = await service.deliver({ consumer: 'notifications', messageKey: 'msg-1', handler });
    expect(second.status).toBe('duplicate');
    expect(calls).toBe(1);
    expect((await service.find('notifications', 'msg-1'))?.attempts).toBe(1);
  });

  it('scopes dedupe per consumer', async () => {
    await service.deliver({ consumer: 'notifications', messageKey: 'shared', handler: async () => undefined });
    const other = await service.deliver({ consumer: 'media', messageKey: 'shared', handler: async () => undefined });
    expect(other.status).toBe('processed');
  });

  it('records a failure and allows an explicit retry', async () => {
    let attempts = 0;
    const handler = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient');
    };
    await expect(
      service.deliver({ consumer: 'notifications', messageKey: 'retry-1', handler }),
    ).rejects.toThrow('transient');
    const failed = await service.find('notifications', 'retry-1');
    expect(failed?.status).toBe('failed');
    expect(failed?.lastError).toBe('transient');

    const retried = await service.deliver({ consumer: 'notifications', messageKey: 'retry-1', handler });
    expect(retried.status).toBe('processed');
    expect(attempts).toBe(2);
    const stored = await service.find('notifications', 'retry-1');
    expect(stored?.attempts).toBe(2);
    expect(stored?.lastError).toBeNull();
  });

  it('reports in_flight instead of running a redelivery twice', async () => {
    await sql`
      INSERT INTO inbox_messages (consumer, message_key, status, attempts, first_seen_at)
      VALUES ('notifications', 'busy-1', 'processing', 1, ${START})
    `.execute(temp.db);
    let calls = 0;
    const outcome = await service.deliver({
      consumer: 'notifications',
      messageKey: 'busy-1',
      handler: async () => {
        calls += 1;
      },
    });
    expect(outcome.status).toBe('in_flight');
    expect(calls).toBe(0);
  });

  it('counts failed messages for operations', async () => {
    await expect(
      service.deliver({
        consumer: 'media',
        messageKey: 'failed-count',
        handler: async () => Promise.reject(new Error('permanent')),
      }),
    ).rejects.toThrow('permanent');
    expect(await service.failedCount()).toBeGreaterThanOrEqual(1);
  });

  it('rejects invalid consumer names', async () => {
    await expect(
      service.deliver({ consumer: 'Bad Consumer', messageKey: 'x', handler: async () => undefined }),
    ).rejects.toThrow(/consumer/);
  });
});
