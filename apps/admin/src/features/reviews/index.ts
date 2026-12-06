/**
 * Admin review moderation (R09-C).
 *
 * All admin traffic goes through the BFF; the browser never holds an admin
 * token. The paths below are the allowlist entries the BFF route must accept
 * for reviews; `ModerationQueue` only calls these.
 */
export interface AdminReview {
  readonly id: string;
  readonly workerId: string;
  readonly rating: number;
  readonly comment: string | null;
  readonly reviewerDisplayName: string | null;
  readonly createdAt: string;
  readonly bookingId: string;
  readonly reviewerId: string;
  readonly visibility: 'visible' | 'hidden';
  readonly version: number;
}

export interface AdminReviewPage {
  readonly items: readonly AdminReview[];
  readonly nextCursor: string | null;
}

export type ModerationDecision = 'hide' | 'restore';
export type ReviewFilter = 'all' | 'visible' | 'hidden';

export const REVIEWS_BFF_PATHS = {
  list: '/api/bff/admin/reviews',
  moderation: (id: string): string => `/api/bff/admin/reviews/${id}/moderation`,
} as const;

/** Additions this assignment makes to the BFF allowlist. */
export const REVIEWS_BFF_ALLOWLIST: readonly (string | RegExp)[] = [
  REVIEWS_BFF_PATHS.list,
  /^\/api\/bff\/admin\/reviews\/[0-9a-f-]{36}\/moderation$/,
];

export class AdminReviewApiError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
    this.name = 'AdminReviewApiError';
  }
}

export interface AdminReviewsClient {
  list(input?: { readonly cursor?: string; readonly limit?: number }): Promise<AdminReviewPage>;
  moderate(
    id: string,
    input: { readonly decision: ModerationDecision; readonly reason: string; readonly version: number },
  ): Promise<AdminReview>;
}

export function createAdminReviewsClient(options: {
  readonly fetchImpl?: typeof fetch;
} = {}): AdminReviewsClient {
  const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(path, {
      ...init,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) throw new AdminReviewApiError(await codeFrom(response), response.status);
    return (await response.json()) as T;
  };

  return {
    list: (input = {}) => {
      const query = new URLSearchParams();
      if (input.cursor) query.set('cursor', input.cursor);
      if (input.limit !== undefined) query.set('limit', String(input.limit));
      const suffix = query.toString();
      return request<AdminReviewPage>(`${REVIEWS_BFF_PATHS.list}${suffix ? `?${suffix}` : ''}`);
    },
    moderate: (id, input) =>
      request<AdminReview>(REVIEWS_BFF_PATHS.moderation(id), {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  };
}

export type ModerationInput =
  | {
      readonly ok: true;
      readonly value: { readonly decision: ModerationDecision; readonly reason: string; readonly version: number };
    }
  | { readonly ok: false; readonly message: string };

/** The reason is mandatory and the version is the one the queue rendered. */
export function moderationInput(
  review: AdminReview,
  decision: ModerationDecision,
  reason: string,
): ModerationInput {
  const trimmed = reason.trim();
  if (trimmed.length < 3) {
    return { ok: false, message: 'Add a short reason before changing a review.' };
  }
  if (trimmed.length > 500) {
    return { ok: false, message: 'Keep the reason under 500 characters.' };
  }
  if (review.visibility === 'hidden' && decision === 'hide') {
    return { ok: false, message: 'This review is already hidden.' };
  }
  if (review.visibility === 'visible' && decision === 'restore') {
    return { ok: false, message: 'This review is already visible.' };
  }
  return { ok: true, value: { decision, reason: trimmed, version: review.version } };
}

export function moderationAction(visibility: AdminReview['visibility']): {
  readonly decision: ModerationDecision;
  readonly label: string;
} {
  return visibility === 'visible'
    ? { decision: 'hide', label: 'Hide review' }
    : { decision: 'restore', label: 'Restore review' };
}

export function filterReviews(
  items: readonly AdminReview[],
  filter: ReviewFilter,
): readonly AdminReview[] {
  if (filter === 'all') return items;
  return items.filter((review) =>
    filter === 'hidden' ? review.visibility === 'hidden' : review.visibility === 'visible',
  );
}

export function applyModeration(
  items: readonly AdminReview[],
  updated: AdminReview,
): readonly AdminReview[] {
  return items.map((review) => (review.id === updated.id ? updated : review));
}

const SAFE_MESSAGES: Record<string, string> = {
  STALE_VERSION: 'This review changed elsewhere. Reload the queue before deciding again.',
  INVALID_REASON: 'Add a short reason before changing a review.',
  FORBIDDEN: 'Your account cannot moderate reviews.',
  REVIEW_NOT_FOUND: 'This review no longer exists. Reload the queue.',
};

export function reviewErrorMessage(code: string | null): string {
  if (!code) return 'The moderation action could not be saved. Try again.';
  return SAFE_MESSAGES[code] ?? 'The moderation action could not be saved. Try again.';
}

export function formatAdminDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return date.toISOString().slice(0, 16).replace('T', ' ');
}

async function codeFrom(response: { json: () => Promise<unknown> }): Promise<string> {
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string' && /^[A-Z0-9_]{3,64}$/.test(body.code)) return body.code;
  } catch {
    // A non-JSON error body carries no safe code.
  }
  return 'REVIEWS_UNAVAILABLE';
}
