import { Inject, Injectable, Optional } from '@nestjs/common';

import { AppError } from '../../common/errors/app-error.js';
import { DEFAULT_RETRY_POLICY, type RetryPolicy } from '../backoff.js';
import { CLOCK, systemClock, type Clock } from '../clock.js';
import {
  SchedulerRepository,
  type ScheduledActionRow,
} from './scheduler.repository.js';

const KIND = /^[a-z][a-z0-9_]{1,63}(\.[a-z0-9_]{1,63})+$/;
const AGGREGATE_TYPE = /^[a-z][a-z0-9_]{1,63}$/;
export const DEFAULT_SCHEDULER_LEASE_MS = 60_000;
export const DEFAULT_SCHEDULED_MAX_ATTEMPTS = 5;

export type ScheduledHandler = (action: ScheduledActionRow) => Promise<void>;

export interface ScheduleRequest {
  readonly kind: string;
  readonly logicalKey: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly dueAt: Date;
  readonly payload?: unknown;
  readonly maxAttempts?: number;
}

export interface RunDueSummary {
  readonly claimed: number;
  readonly completed: number;
  readonly retried: number;
  readonly failed: number;
}

/**
 * Due-action scheduler.
 *
 * Contract:
 * - `due_at` in PostgreSQL decides when work runs; an EventBridge tick only
 *   asks this service to scan. A missed tick delays work, never loses it.
 * - Claims use `FOR UPDATE SKIP LOCKED` with a lease, so several scheduler
 *   instances can run at once; an expired lease is reclaimed after a crash.
 * - A handler failure is retried with backoff and terminally fails only after
 *   `max_attempts`; an unknown kind takes the same path, because silently
 *   dropping it would hide a deployment mismatch.
 * - Handlers must be idempotent: at-least-once execution can repeat an action
 *   whose completion was not recorded before a crash.
 */
@Injectable()
export class SchedulerService {
  constructor(
    private readonly repo: SchedulerRepository,
    @Optional() @Inject(CLOCK) private readonly clock: Clock = systemClock,
    @Optional() private readonly policy: RetryPolicy = DEFAULT_RETRY_POLICY,
  ) {}

  async schedule(request: ScheduleRequest): Promise<ScheduledActionRow> {
    if (!KIND.test(request.kind)) {
      throw new AppError('INVALID_SCHEDULE_KIND', 'kind must be lower snake case', 400);
    }
    if (!AGGREGATE_TYPE.test(request.aggregateType)) {
      throw new AppError('INVALID_AGGREGATE_TYPE', 'aggregate type must be lower snake case', 400);
    }
    if (Number.isNaN(request.dueAt.getTime())) {
      throw new AppError('INVALID_DUE_AT', 'dueAt must be a valid date', 400);
    }
    return this.repo.upsert({
      kind: request.kind,
      logicalKey: request.logicalKey,
      aggregateType: request.aggregateType,
      aggregateId: request.aggregateId,
      payload: request.payload ?? {},
      dueAt: request.dueAt,
      maxAttempts: request.maxAttempts ?? DEFAULT_SCHEDULED_MAX_ATTEMPTS,
      now: this.clock.now(),
    });
  }

  async cancel(kind: string, logicalKey: string): Promise<boolean> {
    return this.repo.cancel({ kind, logicalKey, now: this.clock.now() });
  }

  async dueCount(): Promise<number> {
    return this.repo.countDue(this.clock.now());
  }

  async findById(id: string): Promise<ScheduledActionRow | null> {
    return this.repo.findById(id);
  }

  /**
   * Claims and runs due actions in due order. Handlers run sequentially so a
   * slow action does not overtake an earlier one for the same aggregate.
   */
  async runDue(input: {
    readonly owner: string;
    readonly handlers: Readonly<Record<string, ScheduledHandler>>;
    readonly limit?: number;
    readonly leaseMs?: number;
  }): Promise<RunDueSummary> {
    const now = this.clock.now();
    const actions = await this.repo.claimDue({
      now,
      owner: input.owner,
      limit: Math.min(Math.max(input.limit ?? 25, 1), 200),
      leaseUntil: new Date(now.getTime() + (input.leaseMs ?? DEFAULT_SCHEDULER_LEASE_MS)),
    });

    let completed = 0;
    let retried = 0;
    let failed = 0;
    for (const action of actions) {
      const handler = input.handlers[action.kind];
      if (!handler) {
        const outcome = await this.repo.markFailed({
          id: action.id,
          owner: input.owner,
          now: this.clock.now(),
          error: `no handler registered for kind ${action.kind}`,
          policy: this.policy,
        });
        if (outcome.failed) failed += 1;
        else retried += 1;
        continue;
      }
      try {
        await handler(action);
        const recorded = await this.repo.markCompleted({
          id: action.id,
          owner: input.owner,
          now: this.clock.now(),
        });
        // A lost lease means another instance reclaimed the action; it owns the
        // outcome now, and that is the expected at-least-once overlap.
        if (recorded) completed += 1;
      } catch (error) {
        const outcome = await this.repo.markFailed({
          id: action.id,
          owner: input.owner,
          now: this.clock.now(),
          error: error instanceof Error ? error.message : String(error),
          policy: this.policy,
        });
        if (outcome.failed) failed += 1;
        else retried += 1;
      }
    }

    return { claimed: actions.length, completed, retried, failed };
  }
}
