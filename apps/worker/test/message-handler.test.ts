import { describe, expect, it } from 'vitest';
import { QuotesService } from '@hs/backend/src/modules/quotes/quotes.service.js';
import { SchedulerService } from '@hs/backend/src/reliability/scheduling/scheduler.service.js';
import type { JobEventEnvelope } from '@hs/backend/src/reliability/sqs/envelope.js';
import type { ScheduledActionRow } from '@hs/backend/src/reliability/scheduling/scheduler.repository.js';

import { MessageHandler, QUOTES_EXPIRE_DUE, SCHEDULER_TICK } from '../src/message-handler.js';

interface QuotesCall {
  readonly reason: string;
  readonly cutoff: string | undefined;
}

interface SchedulerCall {
  readonly owner: string;
  readonly kinds: readonly string[];
  readonly run: (kind: string, action: ScheduledActionRow) => Promise<void>;
}

function build() {
  const quotesCalls: QuotesCall[] = [];
  const schedulerCalls: SchedulerCall[] = [];
  const quotes = {
    expireDueQuotes: async (actor: { kind: string; reason?: string }, at?: string) => {
      quotesCalls.push({ reason: actor.reason ?? actor.kind, cutoff: at });
      return 0;
    },
  };
  const scheduler = {
    runDue: async (input: {
      owner: string;
      handlers: Record<string, (action: ScheduledActionRow) => Promise<void>>;
    }) => {
      schedulerCalls.push({
        owner: input.owner,
        kinds: Object.keys(input.handlers),
        run: async (kind, action) => {
          const handler = input.handlers[kind];
          if (!handler) throw new Error(`missing ${kind}`);
          await handler(action);
        },
      });
      return { claimed: 0, completed: 0, retried: 0, failed: 0 };
    },
  };
  const handler = new MessageHandler(
    quotes as unknown as QuotesService,
    scheduler as unknown as SchedulerService,
  );
  return { handler, quotesCalls, schedulerCalls };
}

function envelope(overrides: Partial<JobEventEnvelope> = {}): JobEventEnvelope {
  return {
    schemaVersion: 1,
    eventId: 'evt-1',
    eventType: QUOTES_EXPIRE_DUE,
    aggregateType: 'quote',
    aggregateId: 'quote-1',
    occurredAt: new Date('2026-04-01T09:00:00.000Z'),
    correlationId: 'corr-1',
    requestId: null,
    payload: {},
    bodyBytes: 100,
    ...overrides,
  };
}

describe('worker message handler', () => {
  it('registers only the seams that exist', () => {
    const { handler } = build();
    expect([...handler.handlers.keys()].sort()).toEqual([QUOTES_EXPIRE_DUE, SCHEDULER_TICK]);
  });

  it('runs the quote sweep as a system actor at the event time', async () => {
    const { handler, quotesCalls } = build();
    const run = handler.handlers.get(QUOTES_EXPIRE_DUE);
    expect(run).toBeTypeOf('function');

    await run!(envelope());

    expect(quotesCalls).toEqual([
      { reason: 'worker:quotes.expire_due', cutoff: '2026-04-01T09:00:00.000Z' },
    ]);
  });

  it('replays a delayed event with its own cutoff, not the current clock', async () => {
    const { handler, quotesCalls } = build();
    await handler.handlers.get(QUOTES_EXPIRE_DUE)!(
      envelope({ occurredAt: new Date('2026-03-01T00:00:00.000Z') }),
    );
    expect(quotesCalls[0]?.cutoff).toBe('2026-03-01T00:00:00.000Z');
  });

  it('never expires quotes past the current clock for a future-dated event', async () => {
    const { handler, quotesCalls } = build();
    const startedAt = Date.now();

    await handler.handlers.get(QUOTES_EXPIRE_DUE)!(
      envelope({ occurredAt: new Date(startedAt + 24 * 60 * 60 * 1000) }),
    );

    const cutoff = quotesCalls[0]?.cutoff;
    expect(cutoff).toBeTypeOf('string');
    const cutoffMs = new Date(cutoff!).getTime();
    expect(cutoffMs).toBeGreaterThanOrEqual(startedAt);
    expect(cutoffMs).toBeLessThanOrEqual(Date.now());
  });

  it('runs due scheduled actions through the scheduler', async () => {
    const { handler, schedulerCalls, quotesCalls } = build();
    await handler.handlers.get(SCHEDULER_TICK)!(envelope({ eventType: SCHEDULER_TICK }));

    expect(schedulerCalls).toHaveLength(1);
    expect(schedulerCalls[0]?.owner).toContain('worker-tick');
    expect(schedulerCalls[0]?.kinds).toEqual([QUOTES_EXPIRE_DUE]);

    await schedulerCalls[0]!.run(QUOTES_EXPIRE_DUE, {} as ScheduledActionRow);
    expect(quotesCalls[0]?.reason).toBe('worker:scheduler.tick');
    expect(quotesCalls[0]?.cutoff).toBeUndefined();
  });

  it('has no handler for a payment event', () => {
    const { handler } = build();
    expect(handler.handlers.get('payments.capture')).toBeUndefined();
  });
});
