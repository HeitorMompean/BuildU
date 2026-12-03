import type { BookingId, DisputeId, JobId, QuoteId, UserId, WorkerId } from '../common/ids.js';
import type { Instant } from '../common/time.js';

/**
 * Booking aggregate and lifecycle states (`data-and-api-spec.md` §3):
 *
 *   pending_payment -> scheduled -> in_progress -> completed
 *   pending_payment/scheduled -> cancelled
 *   scheduled/in_progress/completed -> disputed (approved dispute policy only)
 *
 * A dispute is a separate aggregate associated with the booking; the booking
 * keeps its status and records `disputeId`. Transitions live in
 * `booking-transitions.ts`.
 */
export const BOOKING_STATES = [
  'pending_payment',
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
  'disputed',
] as const;

export type BookingState = (typeof BOOKING_STATES)[number];

export const TERMINAL_BOOKING_STATES = ['cancelled', 'disputed'] as const;

export interface Booking {
  readonly id: BookingId;
  readonly jobId: JobId;
  readonly quoteId: QuoteId;
  readonly customerId: UserId;
  readonly workerId: WorkerId;
  readonly state: BookingState;
  readonly version: number;
  readonly scheduledStart: Instant;
  readonly scheduledEnd: Instant;
  /** Separate dispute association; booking status is retained. */
  readonly disputeId?: DisputeId;
}

/**
 * `completed` is not terminal because a completed booking may still be
 * disputed; `cancelled` and `disputed` have no outgoing edge.
 */
export function isTerminalBookingState(state: BookingState): boolean {
  return (TERMINAL_BOOKING_STATES as readonly string[]).includes(state);
}
