import type { BookingId, DisputeId, UserId } from '../common/ids.js';
import { fail, type Result, ok } from '../common/result.js';
import type { Instant } from '../common/time.js';
import { hasPermission } from '../identity/permissions.js';
import type { Principal } from '../identity/roles.js';

/**
 * Dispute lifecycle (`data-and-api-spec.md` §3):
 *
 *   open -> under_review -> resolved -> closed
 *
 * A dispute is a separate aggregate associated with a completed booking; the
 * booking keeps its own status. Administrative actions require the
 * `disputes:resolve` permission.
 */
export const DISPUTE_STATES = ['open', 'under_review', 'resolved', 'closed'] as const;
export type DisputeState = (typeof DISPUTE_STATES)[number];

export interface Dispute {
  readonly id: DisputeId;
  readonly bookingId: BookingId;
  readonly openedBy: UserId;
  readonly state: DisputeState;
  readonly version: number;
  readonly openedAt: Instant;
  readonly resolution?: string;
}

export const DISPUTE_TRANSITIONS: Record<DisputeState, readonly DisputeState[]> = {
  open: ['under_review'],
  under_review: ['resolved'],
  resolved: ['closed'],
  closed: [],
};

export function canTransitionDispute(from: DisputeState, to: DisputeState): boolean {
  return DISPUTE_TRANSITIONS[from].includes(to);
}

export interface DisputeTransitionCommand {
  readonly to: DisputeState;
  readonly expectedVersion: number;
  /** Required when resolving; stored as the immutable resolution summary. */
  readonly resolution?: string;
  readonly reason?: string;
}

export interface DisputeTransitionContext {
  readonly actor: Principal;
  readonly at: Instant;
}

export function transitionDispute(
  dispute: Dispute,
  command: DisputeTransitionCommand,
  context: DisputeTransitionContext,
): Result<Dispute> {
  if (!Number.isSafeInteger(command.expectedVersion) || command.expectedVersion !== dispute.version) {
    return fail('STALE_VERSION', 'dispute version does not match the expected version', {
      expected: command.expectedVersion,
      actual: dispute.version,
    });
  }

  if (!canTransitionDispute(dispute.state, command.to)) {
    const terminal = DISPUTE_TRANSITIONS[dispute.state].length === 0;
    return terminal
      ? fail('TERMINAL_STATE', 'a closed dispute cannot transition', { state: dispute.state })
      : fail('INVALID_TRANSITION', 'dispute transition is not allowed', {
          from: dispute.state,
          to: command.to,
        });
  }

  const mayResolve = hasPermission(context.actor, 'disputes:resolve');
  if (!mayResolve && context.actor.kind !== 'system') {
    return fail('FORBIDDEN_ACTOR', 'dispute review requires the disputes:resolve permission', {
      role: context.actor.kind,
    });
  }

  if (command.to === 'resolved') {
    const resolution = command.resolution?.trim() ?? '';
    if (resolution.length === 0) {
      return fail('INVALID_DISPUTE_STATE', 'resolution requires a non-empty summary');
    }
    return ok({
      ...dispute,
      state: 'resolved',
      version: dispute.version + 1,
      resolution,
    });
  }

  return ok({ ...dispute, state: command.to, version: dispute.version + 1 });
}

/** Total open disputes for one booking; more than zero blocks a second dispute. */
export function hasOpenDispute(disputes: readonly Dispute[]): boolean {
  return disputes.some((dispute) => dispute.state !== 'closed');
}
