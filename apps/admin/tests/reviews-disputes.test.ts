import { describe, expect, it, vi } from 'vitest';

import {
  AdminReviewApiError,
  applyModeration,
  createAdminReviewsClient,
  filterReviews,
  moderationAction,
  moderationInput,
  reviewErrorMessage,
  type AdminReview,
} from '../src/features/reviews/index.js';
import {
  OUTCOMES,
  AdminDisputeApiError,
  applyResolution,
  createAdminDisputesClient,
  disputeErrorMessage,
  filterDisputes,
  isResolvable,
  outcomeLabel,
  resolutionInput,
  type AdminDispute,
} from '../src/features/disputes/index.js';

const REVIEW_ID = '11111111-1111-4111-8111-111111111111';
const DISPUTE_ID = '22222222-2222-4222-8222-222222222222';

function review(overrides: Partial<AdminReview> = {}): AdminReview {
  return {
    id: REVIEW_ID,
    workerId: '33333333-3333-4333-8333-333333333333',
    rating: 2,
    comment: 'Rude and late',
    reviewerDisplayName: 'Alex',
    createdAt: '2026-03-05T09:00:00.000Z',
    bookingId: '44444444-4444-4444-8444-444444444444',
    reviewerId: '55555555-5555-4555-8555-555555555555',
    visibility: 'visible',
    version: 1,
    ...overrides,
  };
}

function dispute(overrides: Partial<AdminDispute> = {}): AdminDispute {
  return {
    id: DISPUTE_ID,
    bookingId: '44444444-4444-4444-8444-444444444444',
    openedBy: '55555555-5555-4555-8555-555555555555',
    status: 'open',
    reason: 'quality',
    description: 'The work was left unfinished.',
    evidence: [],
    resolution: null,
    createdAt: '2026-03-05T09:00:00.000Z',
    updatedAt: '2026-03-05T09:00:00.000Z',
    version: 1,
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

describe('review moderation logic', () => {
  it('requires a reason and sends the rendered version', () => {
    expect(moderationInput(review(), 'hide', '  ')).toMatchObject({ ok: false });
    expect(moderationInput(review(), 'hide', ' abusive ')).toEqual({
      ok: true,
      value: { decision: 'hide', reason: 'abusive', version: 1 },
    });
  });

  it('refuses a no-op decision', () => {
    expect(moderationInput(review({ visibility: 'hidden', version: 2 }), 'hide', 'spam')).toMatchObject({
      ok: false,
      message: 'This review is already hidden.',
    });
  });

  it('maps visibility to the next action', () => {
    expect(moderationAction('visible')).toEqual({ decision: 'hide', label: 'Hide review' });
    expect(moderationAction('hidden')).toEqual({ decision: 'restore', label: 'Restore review' });
  });

  it('filters and replaces one row', () => {
    const hidden = review({ visibility: 'hidden', version: 2 });
    const items = [review(), hidden];
    expect(filterReviews(items, 'hidden')).toEqual([hidden]);
    expect(filterReviews(items, 'visible')).toEqual([items[0]]);
    expect(filterReviews(items, 'all')).toHaveLength(2);
    const updated = { ...hidden, visibility: 'visible' as const, version: 1 };
    expect(applyModeration(items, updated)[1]).toEqual(updated);
  });

  it('never echoes an unknown error code', () => {
    expect(reviewErrorMessage('STALE_VERSION')).toMatch(/changed elsewhere/);
    expect(reviewErrorMessage('PROVIDER_INTERNAL')).toBe(
      'The moderation action could not be saved. Try again.',
    );
  });
});

describe('admin reviews client', () => {
  it('lists through the BFF with paging', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { items: [review()], nextCursor: null }));
    const client = createAdminReviewsClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await client.list({ limit: 25, cursor: 'abc' });

    const [url] = (fetchImpl as unknown as { mock: { calls: [string][] } }).mock.calls[0]!;
    expect(url).toBe('/api/bff/admin/reviews?cursor=abc&limit=25');
  });

  it('posts a moderation decision to the allowlisted path', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, review({ visibility: 'hidden', version: 2 })));
    const client = createAdminReviewsClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await client.moderate(REVIEW_ID, { decision: 'hide', reason: 'abusive', version: 1 });

    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe(`/api/bff/admin/reviews/${REVIEW_ID}/moderation`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ decision: 'hide', reason: 'abusive', version: 1 });
  });

  it('maps a stale version without leaking the response body', async () => {
    const fetchImpl = async () => jsonResponse(409, { code: 'STALE_VERSION', message: 'internal' });
    const client = createAdminReviewsClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const error = await client.list().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AdminReviewApiError);
    expect((error as AdminReviewApiError).code).toBe('STALE_VERSION');
  });
});

describe('dispute resolution logic', () => {
  it('requires a meaningful summary and carries the version', () => {
    expect(resolutionInput(dispute(), 'customer', 'too short')).toMatchObject({ ok: false });
    expect(
      resolutionInput(dispute(), 'split', '  Both parties contributed to the disagreement.  '),
    ).toEqual({
      ok: true,
      value: { outcome: 'split', summary: 'Both parties contributed to the disagreement.', version: 1 },
    });
  });

  it('refuses to resolve a closed case', () => {
    for (const status of ['resolved', 'closed'] as const) {
      expect(resolutionInput(dispute({ status }), 'no_action', 'Enough detail to resolve this.')).toMatchObject({
        ok: false,
        message: 'This dispute is already closed.',
      });
      expect(isResolvable(status)).toBe(false);
    }
    expect(isResolvable('open')).toBe(true);
    expect(isResolvable('under_review')).toBe(true);
  });

  it('filters and replaces one dispute', () => {
    const resolved = dispute({ status: 'resolved' });
    const items = [dispute(), resolved];
    expect(filterDisputes(items, 'open')).toEqual([items[0]]);
    expect(filterDisputes(items, 'all')).toHaveLength(2);
    expect(applyResolution(items, resolved)[1]).toEqual(resolved);
  });

  it('labels every outcome', () => {
    for (const outcome of OUTCOMES) expect(outcomeLabel(outcome).length).toBeGreaterThan(3);
  });

  it('never echoes an unknown error code', () => {
    expect(disputeErrorMessage('STALE_VERSION')).toMatch(/changed elsewhere/);
    expect(disputeErrorMessage('SOMETHING_INTERNAL')).toBe(
      'The dispute could not be updated. Try again.',
    );
  });
});

describe('admin disputes client', () => {
  it('lists with a status filter', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { items: [dispute()], nextCursor: null }));
    const client = createAdminDisputesClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await client.list({ status: 'under_review' });

    const [url] = (fetchImpl as unknown as { mock: { calls: [string][] } }).mock.calls[0]!;
    expect(url).toBe('/api/bff/admin/disputes?status=under_review');
  });

  it('posts a resolution to the allowlisted path', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, dispute({ status: 'resolved', version: 3 })));
    const client = createAdminDisputesClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    await client.resolve(DISPUTE_ID, {
      outcome: 'customer',
      summary: 'Evidence supports the customer.',
      version: 1,
    });

    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]!;
    expect(url).toBe(`/api/bff/admin/disputes/${DISPUTE_ID}/resolution`);
    expect(JSON.parse(String(init.body))).toEqual({
      outcome: 'customer',
      summary: 'Evidence supports the customer.',
      version: 1,
    });
  });

  it('maps forbidden writes safely', async () => {
    const fetchImpl = async () => jsonResponse(403, { code: 'FORBIDDEN' });
    const client = createAdminDisputesClient({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const error = await client.get(DISPUTE_ID).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AdminDisputeApiError);
    expect(disputeErrorMessage((error as AdminDisputeApiError).code)).toMatch(/cannot resolve/);
  });
});
