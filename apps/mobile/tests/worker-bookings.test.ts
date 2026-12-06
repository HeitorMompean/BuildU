import { describe, expect, it } from 'vitest';

import {
  availableBookingActions,
  bookingActionConfirmation,
  bookingActionLabel,
  bookingScheduleLabel,
  bookingTimeline,
  bookingTotalLabel,
  requiresCancellationReason,
  serviceLocationNote,
  validateCancellationReason,
  type Booking,
} from '../src/features/bookings/index.js';

const BOOKING: Booking = {
  id: '11111111-1111-4111-8111-111111111111',
  jobId: '22222222-2222-4222-8222-222222222222',
  quoteId: '33333333-3333-4333-8333-333333333333',
  customerId: '44444444-4444-4444-8444-444444444444',
  workerId: '55555555-5555-4555-8555-555555555555',
  status: 'scheduled',
  total: { amountMinor: '10497', currency: 'GBP' },
  scheduledStartAt: '2026-05-04T09:00:00.000Z',
  scheduledEndAt: '2026-05-04T11:00:00.000Z',
  startedAt: null,
  completedAt: null,
  cancelledAt: null,
  disputeEligible: false,
  createdAt: '2026-05-01T10:00:00.000Z',
  updatedAt: '2026-05-01T10:00:00.000Z',
  version: 1,
};

describe('availableBookingActions', () => {
  it('offers start and cancel for a scheduled booking', () => {
    expect(availableBookingActions('scheduled')).toEqual(['start', 'cancel']);
  });

  it('offers only completion while work is in progress', () => {
    expect(availableBookingActions('in_progress')).toEqual(['complete']);
  });

  it('offers nothing for completed and cancelled bookings', () => {
    expect(availableBookingActions('completed')).toEqual([]);
    expect(availableBookingActions('cancelled')).toEqual([]);
  });

  it('can withhold cancellation when policy does not grant it', () => {
    expect(availableBookingActions('pending_payment', { workerMayCancel: false })).toEqual([
      'start',
    ]);
  });
});

describe('confirmations and reasons', () => {
  it('marks cancellation destructive and requiring a reason', () => {
    expect(bookingActionConfirmation('cancel').destructive).toBe(true);
    expect(requiresCancellationReason('cancel')).toBe(true);
    expect(requiresCancellationReason('start')).toBe(false);
    expect(bookingActionLabel('complete')).toBe('Mark complete');
  });

  it('validates the cancellation reason', () => {
    expect(validateCancellationReason('')).toMatch(/short reason/i);
    expect(validateCancellationReason(' x ')).toMatch(/short reason/i);
    expect(validateCancellationReason('Access to the property was refused')).toBeNull();
    expect(validateCancellationReason('x'.repeat(501))).toMatch(/under 500/);
  });
});

describe('privacy and labels', () => {
  it('never claims to know the exact address from a booking response', () => {
    const note = serviceLocationNote();
    expect(note).toMatch(/exact service address is not included/i);
    expect(note).not.toMatch(/\d{1,5}\s+\w+\s+(street|road|avenue)/i);
  });

  it('formats schedule, total and progress', () => {
    expect(bookingScheduleLabel(BOOKING)).toContain('–');
    expect(bookingTotalLabel(BOOKING)).toBe('£104.97');
    expect(bookingTimeline(BOOKING)).toBe('Not started yet');
    expect(
      bookingTimeline({
        ...BOOKING,
        // Generated BookingDto types startedAt as Record<string, never> | null.
        startedAt: '2026-05-04T09:05:00.000Z' as unknown as Record<string, never>,
      }),
    ).toBe('Started');
  });
});
