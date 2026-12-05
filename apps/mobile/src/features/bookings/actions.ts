/**
 * Which lifecycle actions the worker may attempt for a booking state.
 *
 * The server re-checks authorization and the version on every transition; this
 * module only decides which controls to offer. Cancelling is offered while the
 * booking is still cancellable, with an explicit confirmation and reason.
 */

import type { Booking } from './api.js';

export type BookingAction = 'start' | 'complete' | 'cancel';

export interface BookingActionPolicy {
  /** Human-approved policy input; the API still decides the final answer. */
  readonly workerMayCancel?: boolean;
}

export function availableBookingActions(
  status: Booking['status'],
  policy: BookingActionPolicy = {},
): readonly BookingAction[] {
  const mayCancel = policy.workerMayCancel ?? true;
  switch (status) {
    case 'pending_payment':
    case 'scheduled':
      return mayCancel ? ['start', 'cancel'] : ['start'];
    case 'in_progress':
      return ['complete'];
    case 'completed':
    case 'cancelled':
      return [];
    default:
      return [];
  }
}

export function bookingActionLabel(action: BookingAction): string {
  switch (action) {
    case 'start':
      return 'Start work';
    case 'complete':
      return 'Mark complete';
    case 'cancel':
      return 'Cancel booking';
  }
}

export function bookingActionConfirmation(action: BookingAction): {
  readonly title: string;
  readonly message: string;
  readonly destructive: boolean;
} {
  switch (action) {
    case 'start':
      return {
        title: 'Start this booking?',
        message: 'Only start once you are at the agreed service location.',
        destructive: false,
      };
    case 'complete':
      return {
        title: 'Mark the work complete?',
        message: 'The customer will be asked to review the completed work.',
        destructive: false,
      };
    case 'cancel':
      return {
        title: 'Cancel this booking?',
        message: 'The customer is notified and the booking cannot be restarted.',
        destructive: true,
      };
  }
}

export function requiresCancellationReason(action: BookingAction): boolean {
  return action === 'cancel';
}

export function validateCancellationReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < 3) return 'Give a short reason so the customer understands.';
  if (trimmed.length > 500) return 'Keep the reason under 500 characters.';
  return null;
}

/**
 * Booking responses deliberately carry no address fields. The exact service
 * location is never inferred or reconstructed on the client.
 */
export function serviceLocationNote(): string {
  return 'The exact service address is not included in the booking response. Use the location the customer shared when the booking was agreed.';
}
