import type { JobState } from './job.js';
import { isTerminalJobState, type Job } from './job.js';
import { fail, type Result, ok } from '../common/result.js';
import type { Instant } from '../common/time.js';
import type { Principal } from '../identity/roles.js';
import { hasPermission } from '../identity/permissions.js';

/**
 * Job lifecycle edges from `data-and-api-spec.md` §3:
 *
 *   draft -> open -> matching -> awaiting_quote_selection -> booked -> closed
 *   draft/open/matching/awaiting_quote_selection -> cancelled
 *   open/matching/awaiting_quote_selection -> expired
 */
export const JOB_TRANSITIONS: Record<JobState, readonly JobState[]> = {
  draft: ['open', 'cancelled'],
  open: ['matching', 'cancelled', 'expired'],
  matching: ['awaiting_quote_selection', 'cancelled', 'expired'],
  awaiting_quote_selection: ['booked', 'cancelled', 'expired'],
  booked: ['closed'],
  closed: [],
  cancelled: [],
  expired: [],
};

export function canTransitionJob(from: JobState, to: JobState): boolean {
  return JOB_TRANSITIONS[from].includes(to);
}

export function jobTargetStates(from: JobState): readonly JobState[] {
  return JOB_TRANSITIONS[from];
}

export interface JobTransitionCommand {
  readonly to: JobState;
  /** Optimistic-concurrency token the caller read; stale values are rejected. */
  readonly expectedVersion: number;
  /** Set only by the accept-quote orchestration when entering `booked`. */
  readonly hasActiveAssignment?: boolean;
  readonly reason?: string;
}

export interface JobTransitionContext {
  readonly actor: Principal;
  readonly at: Instant;
}

/**
 * Applies one explicit job transition with actor, state, and version guards.
 *
 * A controller never supplies a free-form target status: callers map their
 * endpoint to a named transition, and this function decides whether the actor
 * may perform it. Entering `booked` requires an active assignment, which only
 * the accept-quote orchestration can attest.
 */
export function transitionJob(
  job: Job,
  command: JobTransitionCommand,
  context: JobTransitionContext,
): Result<Job> {
  if (!Number.isSafeInteger(command.expectedVersion) || command.expectedVersion !== job.version) {
    return fail('STALE_VERSION', 'job version does not match the expected version', {
      expected: command.expectedVersion,
      actual: job.version,
    });
  }

  if (isTerminalJobState(job.state)) {
    return fail('TERMINAL_STATE', 'a terminal job cannot transition', { state: job.state });
  }

  if (!canTransitionJob(job.state, command.to)) {
    return fail('INVALID_TRANSITION', 'job transition is not allowed', {
      from: job.state,
      to: command.to,
    });
  }

  const actorCheck = canActorTransitionJob(job, command, context.actor);
  if (!actorCheck.ok) return actorCheck;

  return ok({ ...job, state: command.to, version: job.version + 1 });
}

function isJobOwner(job: Job, principal: Principal): boolean {
  return (
    (principal.kind === 'customer' || principal.kind === 'worker' || principal.kind === 'admin') &&
    principal.userId === job.customerId
  );
}

function canActorTransitionJob(
  job: Job,
  command: JobTransitionCommand,
  actor: Principal,
): Result<true> {
  const adminManage = hasPermission(actor, 'jobs:manage');

  switch (command.to) {
    case 'open':
      if (isJobOwner(job, actor) || adminManage || actor.kind === 'system') return ok(true);
      break;
    case 'cancelled':
      if (isJobOwner(job, actor) || adminManage) return ok(true);
      break;
    case 'matching':
    case 'awaiting_quote_selection':
      if (adminManage || actor.kind === 'system') return ok(true);
      break;
    case 'booked':
      if (actor.kind !== 'system') break;
      if (command.hasActiveAssignment !== true) {
        return fail('ASSIGNMENT_MISMATCH', 'a job cannot be booked without an active assignment', {
          jobId: job.id,
        });
      }
      return ok(true);
    case 'closed':
      if (adminManage || actor.kind === 'system') return ok(true);
      break;
    case 'expired':
      if (adminManage || actor.kind === 'system') return ok(true);
      break;
    default:
      break;
  }

  return fail('FORBIDDEN_ACTOR', 'actor may not perform this job transition', {
    role: actor.kind,
    to: command.to,
  });
}

