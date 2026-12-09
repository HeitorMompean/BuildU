import { describe, expect, it, vi } from 'vitest';

import {
  MAX_COMMENT_LENGTH,
  ReviewApiError,
  createReviewsClient,
  reviewErrorMessage,
  submitReview,
  validateReview,
} from '../src/features/reviews/index.js';
import {
  DISPUTE_REASONS,
  DisputeApiError,
  MAX_EVIDENCE,
  canOpenDispute,
  createDisputesClient,
  disputeErrorMessage,
  disputeStatusLabel,
  openDispute,
  validateDispute,
} from '../src/features/disputes/index.js';
import {
  BookingApiError,
  bookingLoadMessage,
  createBookingsClient,
  loadBooking,
} from '../src/features/disputes/booking.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const KEY = '22222222-2222-4222-8222-222222222222';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('review validation', () => {
  it('accepts 1-5 and trims the comment', () => {
    expect(validateReview({ rating: 5, comment: '  Great  ' })).toEqual({
      ok: true,
      value: { rating: 5, comment: 'Great' },
    });
  });

  it('omits an empty comment', () => {
    const result = validateReview({ rating: 3, comment: '   ' });
    expect(result).toEqual({ ok: true, value: { rating: 3 } });
  });

  it('rejects out-of-range and fractional ratings', () => {
    for (const rating of [0, 6, 4.5, Number.NaN]) {
      expect(validateReview({ rating, comment: '' })).toMatchObject({ ok: false });
    }
  });

  it('rejects an overlong comment', () => {
    expect(validateReview({ rating: 5, comment: 'x'.repeat(MAX_COMMENT_LENGTH + 1) })).toMatchObject({
      ok: false,
      message: expect.stringContaining(String(MAX_COMMENT_LENGTH)),
    });
  });
});

describe('reviews client', () => {
  it('posts one idempotent review request with the bearer token', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(201, {
        id: 'r1',
        workerId: 'w1',
        rating: 4,
        comment: null,
        reviewerDisplayName: 'Alex',
        createdAt: '2026-03-05T09:00:00.000Z',
      }),
    ) as unknown as typeof fetch;
    const client = createReviewsClient({
      baseUrl: 'https://api.test',
      getToken: () => 'token-1',
      fetchImpl,
    });

    const review = await submitReview(client, BOOKING_ID, { rating: 4, comment: ' Good ' }, KEY);

    expect(review.rating).toBe(4);
    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toBe(`https://api.test/v1/bookings/${BOOKING_ID}/review`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['idempotency-key']).toBe(KEY);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer token-1');
    expect(JSON.parse(String(init.body))).toEqual({ rating: 4, comment: 'Good' });
  });

  it('maps a duplicate to a safe code and keeps provider text out', async () => {
    const fetchImpl = async () => jsonResponse(409, { code: 'REVIEW_ALREADY_EXISTS', message: 'internal' });
    const client = createReviewsClient({
      baseUrl: 'https://api.test',
      getToken: () => null,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const error = await submitReview(client, BOOKING_ID, { rating: 5, comment: '' }, KEY).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ReviewApiError);
    expect((error as ReviewApiError).code).toBe('REVIEW_ALREADY_EXISTS');
    expect(reviewErrorMessage((error as ReviewApiError).code)).toBe('You already reviewed this booking.');
  });

  it('does not send an invalid form', async () => {
    const submitReviewCall = vi.fn();
    const client = { submitReview: submitReviewCall };
    await expect(submitReview(client, BOOKING_ID, { rating: 9, comment: '' }, KEY)).rejects.toMatchObject({
      code: 'INVALID_REVIEW',
    });
    expect(submitReviewCall).not.toHaveBeenCalled();
  });

  it('never echoes an unknown error code', () => {
    expect(reviewErrorMessage('SOMETHING_INTERNAL')).toBe('Your review could not be submitted. Try again.');
  });
});

describe('dispute validation', () => {
  it('accepts a described reason and trims it', () => {
    expect(
      validateDispute({ reason: 'quality', description: '  The work was left unfinished.  ' }),
    ).toEqual({
      ok: true,
      value: { reason: 'quality', description: 'The work was left unfinished.' },
    });
  });

  it('requires a real description', () => {
    expect(validateDispute({ reason: 'quality', description: 'too short' })).toMatchObject({ ok: false });
  });

  it('de-duplicates evidence and enforces the cap', () => {
    const ids = Array.from({ length: MAX_EVIDENCE + 1 }, (_, index) =>
      `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    );
    expect(
      validateDispute({ reason: 'other', description: 'A long enough description of the issue.' , evidenceMediaIds: ids }),
    ).toMatchObject({ ok: false });

    const one = validateDispute({
      reason: 'other',
      description: 'A long enough description of the issue.',
      evidenceMediaIds: [ids[0]!, ids[0]!],
    });
    expect(one).toMatchObject({ ok: true, value: { evidenceMediaIds: [ids[0]] } });
  });

  it('hides the form only for a known pre-completion status', () => {
    expect(canOpenDispute({ status: 'completed' })).toBe(true);
    for (const status of ['pending_payment', 'scheduled', 'in_progress', 'cancelled']) {
      expect(canOpenDispute({ status })).toBe(false);
    }
  });

  it('leaves the entry point open when no status is known', () => {
    expect(canOpenDispute(null)).toBe(true);
    expect(canOpenDispute(undefined)).toBe(true);
    expect(canOpenDispute({ status: 'a_state_this_build_does_not_know' })).toBe(true);
  });

  it('exposes the contract reason list', () => {
    expect([...DISPUTE_REASONS]).toEqual([
      'not_completed',
      'quality',
      'safety',
      'payment_issue',
      'other',
    ]);
  });
});

describe('disputes client', () => {
  it('posts the report with an idempotency key', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(201, {
        id: 'd1',
        bookingId: BOOKING_ID,
        openedBy: 'u1',
        status: 'open',
        reason: 'quality',
        description: 'The work was left unfinished.',
        evidence: [],
        resolution: null,
        createdAt: '2026-03-05T09:00:00.000Z',
        updatedAt: '2026-03-05T09:00:00.000Z',
        version: 1,
      }),
    ) as unknown as typeof fetch;
    const client = createDisputesClient({
      baseUrl: 'https://api.test',
      getToken: () => 'token-1',
      fetchImpl,
    });

    const dispute = await openDispute(
      client,
      BOOKING_ID,
      { reason: 'quality', description: 'The work was left unfinished.' },
      KEY,
    );

    expect(dispute.status).toBe('open');
    const [, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect((init.headers as Record<string, string>)['idempotency-key']).toBe(KEY);
    expect(JSON.parse(String(init.body))).toEqual({
      reason: 'quality',
      description: 'The work was left unfinished.',
    });
  });

  it('maps an unowned attachment to a safe message', async () => {
    const client = createDisputesClient({
      baseUrl: 'https://api.test',
      getToken: () => null,
      fetchImpl: (async () => jsonResponse(403, { code: 'UNOWNED_EVIDENCE' })) as unknown as typeof fetch,
    });
    const error = await client.getDispute('d1').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DisputeApiError);
    expect(disputeErrorMessage((error as DisputeApiError).code)).toMatch(/attachment/);
  });

  it('labels lifecycle states for the other party', () => {
    expect(disputeStatusLabel('open')).toBe('Submitted');
    expect(disputeStatusLabel('under_review')).toBe('Under review');
    expect(disputeStatusLabel('resolved')).toBe('Resolved');
    expect(disputeStatusLabel('closed')).toBe('Closed');
  });

  it('does not send an invalid report', async () => {
    const openDisputeCall = vi.fn();
    const client = { openDispute: openDisputeCall, getDispute: vi.fn() };
    await expect(
      openDispute(client, BOOKING_ID, { reason: 'quality', description: 'short' }, KEY),
    ).rejects.toMatchObject({ code: 'INVALID_DISPUTE' });
    expect(openDisputeCall).not.toHaveBeenCalled();
  });
});

describe('booking lookup for the entry points', () => {
  it('reads the participant booking with the bearer token', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, { id: BOOKING_ID, status: 'completed' }),
    ) as unknown as typeof fetch;
    const client = createBookingsClient({
      baseUrl: 'https://api.test',
      getToken: () => 'token-1',
      fetchImpl,
    });

    await expect(client.getBooking(BOOKING_ID)).resolves.toEqual({
      id: BOOKING_ID,
      status: 'completed',
    });
    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe(`https://api.test/v1/bookings/${BOOKING_ID}`);
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer token-1');
  });

  it('reports the documented seam as a safe error instead of a status', async () => {
    const client = createBookingsClient({
      baseUrl: 'https://api.test',
      getToken: () => 'token-1',
      fetchImpl: (async () => jsonResponse(501, { code: 'NOT_IMPLEMENTED' })) as unknown as typeof fetch,
    });

    const result = await loadBooking(client, BOOKING_ID);

    expect(result).toEqual({ ok: false, code: 'NOT_IMPLEMENTED' });
    expect(bookingLoadMessage('NOT_IMPLEMENTED')).toBe('Booking details are not available yet.');
  });

  it('returns the loaded status for gating', async () => {
    const client = createBookingsClient({
      baseUrl: 'https://api.test',
      getToken: () => null,
      fetchImpl: (async () => jsonResponse(200, { id: BOOKING_ID, status: 'scheduled' })) as unknown as typeof fetch,
    });

    await expect(loadBooking(client, BOOKING_ID)).resolves.toEqual({
      ok: true,
      booking: { id: BOOKING_ID, status: 'scheduled' },
    });
  });

  it('turns a failed read into safe copy and never echoes unknown codes', async () => {
    const client = createBookingsClient({
      baseUrl: 'https://api.test',
      getToken: () => 'token-1',
      fetchImpl: (async () => jsonResponse(404, { code: 'BOOKING_NOT_FOUND' })) as unknown as typeof fetch,
    });

    const error = await client.getBooking(BOOKING_ID).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BookingApiError);
    expect(bookingLoadMessage('BOOKING_NOT_FOUND')).toBe('This booking could not be found.');
    expect(bookingLoadMessage(null)).toMatch(/connection/);
    expect(bookingLoadMessage('SOMETHING_INTERNAL')).toBe('The booking could not be loaded. Try again.');
  });
});
