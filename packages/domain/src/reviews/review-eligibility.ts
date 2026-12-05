import type { BookingId, UserId } from '../common/ids.js';
import { fail, type Result, ok } from '../common/result.js';
import type { BookingState } from '../bookings/booking.js';
import type { Principal } from '../identity/roles.js';

/**
 * Review eligibility (`data-and-api-spec.md` §3, migration `0013`):
 * one review per eligible completed booking and participant.
 */
export interface ReviewableBooking {
  readonly id: BookingId;
  readonly state: BookingState;
  readonly customerId: UserId;
  readonly workerId: UserId;
}

export interface ExistingReview {
  readonly bookingId: BookingId;
  readonly reviewerId: UserId;
}

export interface ReviewEligibilityInput {
  readonly booking: ReviewableBooking;
  readonly reviewer: Principal;
  readonly existingReviews: readonly ExistingReview[];
}

export type ReviewRole = 'customer' | 'worker';

/**
 * Returns the participant role the reviewer reviews as, or a domain error.
 * A review is allowed only after completion, only for a participant, and only
 * once per participant per booking.
 */
export function reviewEligibility(input: ReviewEligibilityInput): Result<ReviewRole> {
  const { booking, reviewer } = input;

  if (booking.state !== 'completed') {
    return fail('REVIEW_NOT_ELIGIBLE', 'a review requires a completed booking', {
      state: booking.state,
    });
  }

  if (reviewer.kind !== 'customer' && reviewer.kind !== 'worker') {
    return fail('REVIEW_NOT_ELIGIBLE', 'only booking participants may review', {
      role: reviewer.kind,
    });
  }

  const isCustomer = reviewer.kind === 'customer' && reviewer.userId === booking.customerId;
  const isWorker = reviewer.kind === 'worker' && reviewer.userId === booking.workerId;

  if (!isCustomer && !isWorker) {
    return fail('NOT_A_PARTICIPANT', 'reviewer is not a participant of this booking');
  }

  const alreadyReviewed = input.existingReviews.some(
    (review) => review.bookingId === booking.id && review.reviewerId === reviewer.userId,
  );
  if (alreadyReviewed) {
    return fail('REVIEW_ALREADY_EXISTS', 'this participant already reviewed the booking');
  }

  return ok(isCustomer ? 'customer' : 'worker');
}
