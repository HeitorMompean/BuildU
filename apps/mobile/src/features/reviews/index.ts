/**
 * Reviews feature (R09-C).
 *
 * Framework-free: the screen owns presentation, this module owns validation,
 * the request shape and safe error copy. Eligibility is decided by the server;
 * the UI only avoids offering a form that cannot succeed.
 */
export interface ReviewDto {
  readonly id: string;
  readonly workerId: string;
  readonly rating: number;
  readonly comment: string | null;
  readonly reviewerDisplayName: string | null;
  readonly createdAt: string;
}

export interface ReviewFormValues {
  readonly rating: number;
  readonly comment: string;
}

export type ReviewValidation =
  | { readonly ok: true; readonly value: { readonly rating: number; readonly comment?: string } }
  | { readonly ok: false; readonly message: string };

export const MAX_COMMENT_LENGTH = 2000;

export function validateReview(form: ReviewFormValues): ReviewValidation {
  if (!Number.isInteger(form.rating) || form.rating < 1 || form.rating > 5) {
    return { ok: false, message: 'Choose a rating from 1 to 5.' };
  }
  const comment = form.comment.trim();
  if (comment.length > MAX_COMMENT_LENGTH) {
    return { ok: false, message: `Keep your comment under ${MAX_COMMENT_LENGTH} characters.` };
  }
  return {
    ok: true,
    value: { rating: form.rating, ...(comment.length > 0 ? { comment } : {}) },
  };
}

export class ReviewApiError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
    this.name = 'ReviewApiError';
  }
}

export interface ReviewsClient {
  submitReview(
    bookingId: string,
    body: { readonly rating: number; readonly comment?: string },
    idempotencyKey: string,
  ): Promise<ReviewDto>;
}

export function createReviewsClient(options: {
  readonly baseUrl: string;
  readonly getToken: () => string | null;
  readonly fetchImpl?: typeof fetch;
}): ReviewsClient {
  return {
    async submitReview(bookingId, body, idempotencyKey) {
      const fetchImpl = options.fetchImpl ?? fetch;
      const token = options.getToken();
      const response = await fetchImpl(`${options.baseUrl}/v1/bookings/${bookingId}/review`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        throw new ReviewApiError(await codeFrom(response), response.status);
      }
      return (await response.json()) as ReviewDto;
    },
  };
}

export async function submitReview(
  client: ReviewsClient,
  bookingId: string,
  form: ReviewFormValues,
  idempotencyKey: string,
): Promise<ReviewDto> {
  const validation = validateReview(form);
  if (!validation.ok) throw new ReviewApiError('INVALID_REVIEW', 400);
  return client.submitReview(bookingId, validation.value, idempotencyKey);
}

const SAFE_MESSAGES: Record<string, string> = {
  REVIEW_ALREADY_EXISTS: 'You already reviewed this booking.',
  REVIEW_NOT_ELIGIBLE: 'Reviews open once the booking is complete.',
  NOT_A_PARTICIPANT: 'Only the customer or worker on this booking can review it.',
  REVIEW_TAGS_UNSUPPORTED: 'Review tags are not available yet.',
  INVALID_RATING: 'Choose a rating from 1 to 5.',
  STALE_VERSION: 'This booking changed. Reload it and try again.',
};

export function reviewErrorMessage(code: string | null): string {
  if (!code) return 'Your review could not be submitted. Try again.';
  return SAFE_MESSAGES[code] ?? 'Your review could not be submitted. Try again.';
}

/** A v4-shaped request key; only uniqueness matters, not secrecy. */
export function createRequestKey(): string {
  const cryptoApi = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16);
  });
}

async function codeFrom(response: { json: () => Promise<unknown> }): Promise<string> {
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string' && /^[A-Z0-9_]{3,64}$/.test(body.code)) return body.code;
  } catch {
    // A non-JSON error body carries no safe code.
  }
  return 'REVIEW_FAILED';
}
