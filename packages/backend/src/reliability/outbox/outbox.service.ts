import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { AppError } from '../../common/errors/app-error.js';
import { DEFAULT_RETRY_POLICY, type RetryPolicy } from '../backoff.js';
import { CLOCK, systemClock, type Clock } from '../clock.js';
import { OutboxRepository, type OutboxRow } from './outbox.repository.js';

const EVENT_TYPE = /^[a-z][a-z0-9_]{1,63}(\.[a-z0-9_]{1,63})+$/;
const AGGREGATE_TYPE = /^[a-z][a-z0-9_]{1,63}$/;
export const DEFAULT_OUTBOX_LEASE_MS = 30_000;
export const DEFAULT_OUTBOX_MAX_ATTEMPTS = 5;

export interface EnqueueInput {
  readonly eventType: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly payload: unknown;
  readonly dedupeKey?: string;
  readonly occurredAt?: Date;
  readonly availableAt?: Date;
  readonly maxAttempts?: number;
}

export interface OutboxDelivery extends OutboxRow {
  readonly claimedAt: Date;
}

/**
 * Transactional outbox.
 *
 * Contract:
 * - `enqueue` runs inside the caller's transaction: a rollback leaves no
 *   event, and a commit can never lose one.
 * - Delivery is at-least-once. A handler may run twice after a crash between
 *   success and `complete`; event payloads therefore carry a stable event id
 *   and consumers dedupe (see `InboxService`).
 * - Attempts are counted at claim time. A missing handler is a handler bug:
 *   it follows the same retry/poison path rather than silently dropping work.
 */
@Injectable()
export class OutboxService {
  private readonly policy: RetryPolicy;

  constructor(
    private readonly repo: OutboxRepository,
    @Optional() @Inject(CLOCK) private readonly clock: Clock = systemClock,
    @Optional() policy?: RetryPolicy,
  ) {
    this.policy = policy ?? DEFAULT_RETRY_POLICY;
  }

  async enqueue(input: EnqueueInput, trx?: Transaction<DB>): Promise<{ id: string; duplicate: boolean }> {
    if (!EVENT_TYPE.test(input.eventType)) {
      throw new AppError('INVALID_EVENT_TYPE', 'event type must be dotted lower snake case', 400);
    }
    if (!AGGREGATE_TYPE.test(input.aggregateType)) {
      throw new AppError('INVALID_AGGREGATE_TYPE', 'aggregate type must be lower snake case', 400);
    }
    const now = this.clock.now();
    return this.repo.enqueue(
      {
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        payload: input.payload,
        dedupeKey: input.dedupeKey ?? null,
        occurredAt: input.occurredAt ?? now,
        availableAt: input.availableAt ?? now,
        maxAttempts: input.maxAttempts ?? DEFAULT_OUTBOX_MAX_ATTEMPTS,
      },
      trx,
    );
  }

  async claimDue(options: {
    readonly owner: string;
    readonly limit?: number;
    readonly leaseMs?: number;
  }): Promise<OutboxDelivery[]> {
    const now = this.clock.now();
    const leaseMs = options.leaseMs ?? DEFAULT_OUTBOX_LEASE_MS;
    const rows = await this.repo.claimDue({
      now,
      owner: options.owner,
      limit: Math.min(Math.max(options.limit ?? 25, 1), 500),
      leaseUntil: new Date(now.getTime() + leaseMs),
    });
    return rows.map((row) => ({ ...row, claimedAt: now }));
  }

  async complete(event: { id: string; owner: string }): Promise<boolean> {
    return this.repo.markProcessed({ id: event.id, owner: event.owner, now: this.clock.now() });
  }

  async fail(event: { id: string; owner: string }, error: unknown): Promise<{ recorded: boolean; abandoned: boolean }> {
    const message = error instanceof Error ? error.message : String(error);
    return this.repo.markFailed({
      id: event.id,
      owner: event.owner,
      now: this.clock.now(),
      error: message,
      policy: this.policy,
    });
  }

  async release(event: { id: string; owner: string }): Promise<boolean> {
    return this.repo.release({ id: event.id, owner: event.owner, now: this.clock.now() });
  }

  async pendingCount(): Promise<number> {
    return this.repo.countPending();
  }

  async findById(id: string): Promise<OutboxRow | null> {
    return this.repo.findById(id);
  }
}
