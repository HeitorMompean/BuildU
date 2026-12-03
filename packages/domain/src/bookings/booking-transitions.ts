import { fail, type Result, ok } from '../common/result.js';
import type { Instant } from '../common/time.js';
import type { DisputeId } from '../common/ids.js';
import { hasPermission } from '../identity/permissions.js';
import type { Principal } from '../identity/roles.js';
import type { Booking, BookingState } from './booking.js';

/**
 * Booking lifecycle edges from `data-and-api-spec.md` §3.
 */
export const BOOKING_TRANSITIONS: Record<BookingState, readonly BookingState[]> = {
  pending_payment: ['scheduled', 'cancelled'],
  scheduled: ['in_progress', 'cancelled', 'disputed'],
  in_progress: ['completed', 'disputed'],
  completed: ['disputed'],
  cancelled: [],
  disputed: [],
};

export function canTransitionBooking(from: BookingState, to: BookingState): boolean {
  return BOOKING_TRANSITIONS[from].includes(to);
}

export interface BookingPolicy {
  /** Human policy input; worker cancellation is not granted by default. */
  readonly workerMayCancel?: boolean;
  /** Set only after the human-approved dispute policy exists. */
  readonly disputePolicyApproved?: boolean;
}

export interface BookingTransitionCommand {
  readonly to: BookingState;
  readonly expectedVersion: number;
  readonly reason?: string;
}

export interface BookingTransitionContext {
  readonly actor: Principal;
  readonly at: Instant;
  readonly policy?: BookingPolicy;
}

export function validateSchedule(start: Instant, end: Instant, at: Instant): Result<true> {
  if (!(Date.parse(start) < Date.parse(end))) {
    return fail('INVALID_SCHEDULE', 'schedule start must be strictly before its end');
  }
  if (Date.parse(start) <= Date.parse(at)) {
    return fail('INVALID_SCHEDULE', 'schedule must start after the scheduling instant');
  }
  return ok(true);
}

/**
 * Applies one booking transition with actor, state, version, schedule, and
 * policy guards. Entering `scheduled` is a system decision that follows
 * server-side payment confirmation; a browser return URL never calls it, and
 * the domain itself performs no payment work.
 */
export function transitionBooking(
  booking: Booking,
  command: BookingTransitionCommand,
  context: BookingTransitionContext,
): Result<Booking> {
  if (!Number.isSafeInteger(command.expectedVersion) || command.expectedVersion !== booking.version) {
    return fail('STALE_VERSION', 'booking version does not match the expected version', {
      expected: command.expectedVersion,
      actual: booking.version,
    });
  }

  if (!canTransitionBooking(booking.state, command.to)) {
    const terminal = BOOKING_TRANSITIONS[booking.state].length === 0;
    return terminal
      ? fail('TERMINAL_STATE', 'a terminal booking cannot transition', { state: booking.state })
      : fail('INVALID_TRANSITION', 'booking transition is not allowed', {
          from: booking.state,
          to: command.to,
        });
  }

  const { actor, at, policy } = context;
  const isCustomerOwner = actor.kind === 'customer' && actor.userId === booking.customerId;
  const isAssignedWorker = actor.kind === 'worker' && actor.userId === booking.workerId;
  const adminManage = hasPermission(actor, 'jobs:manage');
  const participant = isCustomerOwner || isAssignedWorker;

  switch (command.to) {
    case 'scheduled':
      if (actor.kind !== 'system') {
        return fail(
          'PAYMENT_CONFIRMATION_REQUIRED',
          'only trusted server-side confirmation may schedule a booking',
          { role: actor.kind },
        );
      }
      break;
    case 'in_progress':
      if (!isAssignedWorker && !adminManage) {
        return fail('FORBIDDEN_ACTOR', 'only the assigned worker may start the booking', {
          role: actor.kind,
        });
      }
      break;
    case 'completed':
      if (!isAssignedWorker && !adminManage) {
        return fail('FORBIDDEN_ACTOR', 'only the assigned worker may complete the booking', {
          role: actor.kind,
        });
      }
      if (Date.parse(at) < Date.parse(booking.scheduledStart)) {
        return fail('INVALID_SCHEDULE', 'a booking cannot complete before its scheduled start');
      }
      break;
    case 'cancelled':
      if (isCustomerOwner || adminManage) break;
      if (isAssignedWorker && policy?.workerMayCancel === true) break;
      return fail('FORBIDDEN_ACTOR', 'actor may not cancel this booking', { role: actor.kind });
    case 'disputed':
      if (policy?.disputePolicyApproved !== true) {
        return fail('DISPUTE_POLICY_NOT_APPROVED', 'disputes are disabled until the policy is approved');
      }
      if (!participant) {
        return fail('NOT_A_PARTICIPANT', 'only booking participants may open a dispute');
      }
      break;
    default:
      return fail('INVALID_TRANSITION', 'unknown booking transition', { to: command.to });
  }

  return ok({ ...booking, state: command.to, version: booking.version + 1 });
}

/** Associates a separate dispute with a completed booking, keeping its status. */
export function associateDispute(booking: Booking, disputeId: DisputeId): Result<Booking> {
  if (booking.state !== 'completed') {
    return fail('BOOKING_NOT_COMPLETED', 'only a completed booking can be disputed', {
      state: booking.state,
    });
  }
  if (booking.disputeId !== undefined) {
    return fail('DISPUTE_ALREADY_OPEN', 'this booking already has an associated dispute');
  }
  return ok({ ...booking, disputeId, version: booking.version + 1 });
}
