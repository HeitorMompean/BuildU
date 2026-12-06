import { Injectable } from '@nestjs/common';
import {
  QuotesService,
  SchedulerService,
  type EventHandler,
  type HandlerRegistry,
  type JobEventEnvelope,
} from '@hs/backend';

/** Existing domain seams this worker knows how to run. */
export const QUOTES_EXPIRE_DUE = 'quotes.expire_due';
export const SCHEDULER_TICK = 'scheduler.tick';

const SYSTEM_QUOTES = { kind: 'system', reason: 'worker:quotes.expire_due' } as const;
const SYSTEM_SCHEDULER = { kind: 'system', reason: 'worker:scheduler.tick' } as const;

/**
 * Maps event types to existing application services.
 *
 * Only seams that already exist are wired: quote expiry (a system sweep) and
 * the scheduler scan whose registered kinds are the same sweeps. Payment,
 * payout, notification and media handlers are deliberately absent — those
 * services are still shells in this round, and inventing them here would cross
 * a module boundary this assignment does not own. Unregistered types are
 * permanent failures and leave the message for the DLQ.
 */
@Injectable()
export class MessageHandler {
  private readonly registry: HandlerRegistry;

  constructor(
    private readonly quotes: QuotesService,
    private readonly scheduler: SchedulerService,
  ) {
    const handlers = new Map<string, EventHandler>();

    handlers.set(QUOTES_EXPIRE_DUE, async (envelope: JobEventEnvelope) => {
      // The event's occurrence time is the sweep cutoff, so a replayed message
      // expires exactly the quotes that were due then, not everything due now.
      // Clamp it to this process's clock: a message dated in the future (clock
      // skew or a bad producer) would otherwise expire quotes that are not yet
      // due, so the cutoff is never later than now.
      const cutoffMs = Math.min(envelope.occurredAt.getTime(), Date.now());
      await this.quotes.expireDueQuotes(SYSTEM_QUOTES, new Date(cutoffMs).toISOString());
    });

    handlers.set(SCHEDULER_TICK, async () => {
      await this.scheduler.runDue({
        owner: `worker-tick:${process.pid}`,
        handlers: {
          [QUOTES_EXPIRE_DUE]: async () => {
            await this.quotes.expireDueQuotes(SYSTEM_SCHEDULER);
          },
        },
      });
    });

    this.registry = handlers;
  }

  /** Read-only view used by the SQS consumer. */
  get handlers(): HandlerRegistry {
    return this.registry;
  }
}
