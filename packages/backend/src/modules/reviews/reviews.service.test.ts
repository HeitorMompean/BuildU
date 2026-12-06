import {
  adminPrincipal,
  customerPrincipal,
  unsafeId,
  workerPrincipal,
} from '@hs/domain';
import type { Kysely } from 'kysely';
import { describe, expect, it, vi } from 'vitest';

import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  AdminReviewListFilter,
  ReviewBookingRecord,
  ReviewListFilter,
  ReviewRecord,
  ReviewsRepository,
} from './reviews.repository.js';
import { ReviewsService } from './reviews.service.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const REVIEW_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';
const WORKER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const WORKER_PROFILE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const OTHER_ID = '88888888-8888-4888-8888-888888888888';
const ADMIN_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const customer = customerPrincipal(unsafeId(CUSTOMER_ID));
const worker = workerPrincipal(unsafeId(WORKER_USER_ID));
const admin = adminPrincipal(unsafeId(ADMIN_ID), ['reviews:moderate']);

function booking(overrides: Partial<ReviewBookingRecord> = {}): ReviewBookingRecord {
  return {
    id: BOOKING_ID,
    customerId: CUSTOMER_ID,
    workerUserId: WORKER_USER_ID,
    status: 'completed',
    completedAt: new Date('2026-03-01T09:00:00.000Z'),
    disputeId: null,
    ...overrides,
  };
}

type MutableReview = { -readonly [K in keyof ReviewRecord]: ReviewRecord[K] };

function review(overrides: Partial<MutableReview> = {}): MutableReview {
  return {
    id: REVIEW_ID,
    bookingId: BOOKING_ID,
    reviewerUserId: CUSTOMER_ID,
    revieweeUserId: WORKER_USER_ID,
    rating: 5,
    comment: 'Great work',
    status: 'published',
    createdAt: new Date('2026-03-02T09:00:00.000Z'),
    updatedAt: new Date('2026-03-02T09:00:00.000Z'),
    reviewerDisplayName: 'Alex',
    workerProfileId: WORKER_PROFILE_ID,
    ...overrides,
  };
}

class FakeRepository {
  booking: ReviewBookingRecord | null = booking();
  reviews: MutableReview[] = [];
  profile: { userId: string } | null = { userId: WORKER_USER_ID };
  publicFilters: ReviewListFilter[] = [];
  adminFilters: AdminReviewListFilter[] = [];

  async findBooking(): Promise<ReviewBookingRecord | null> {
    return this.booking;
  }

  async findReviewerReview(): Promise<{ id: string } | null> {
    return this.reviews.length > 0 ? { id: this.reviews[0]!.id } : null;
  }

  async insertReview(
    _trx: unknown,
    input: { bookingId: string; reviewerUserId: string; revieweeUserId: string; rating: number; comment: string | null },
  ): Promise<ReviewRecord | null> {
    if (this.reviews.some((r) => r.bookingId === input.bookingId && r.reviewerUserId === input.reviewerUserId)) {
      return null;
    }
    const row = review({
      ...input,
      status: 'published',
      createdAt: new Date('2026-03-05T09:00:00.000Z'),
      updatedAt: new Date('2026-03-05T09:00:00.000Z'),
    });
    this.reviews.push(row);
    return row;
  }

  async findWorkerProfile(): Promise<{ userId: string } | null> {
    return this.profile;
  }

  async listPublishedForWorker(_userId: string, filter: ReviewListFilter): Promise<readonly ReviewRecord[]> {
    this.publicFilters.push(filter);
    return this.reviews.filter((r) => r.status === 'published');
  }

  async listForAdmin(filter: AdminReviewListFilter): Promise<readonly ReviewRecord[]> {
    this.adminFilters.push(filter);
    return this.reviews;
  }

  async setStatus(_trx: unknown, id: string, expected: string, next: string): Promise<boolean> {
    const row = this.reviews.find((r) => r.id === id);
    if (!row || row.status !== expected) return false;
    row.status = next;
    return true;
  }

  async findById(id: string): Promise<ReviewRecord | null> {
    return this.reviews.find((r) => r.id === id) ?? null;
  }

  async aggregateForWorker(): Promise<{ average: number | null; count: number }> {
    return { average: 4.5, count: 2 };
  }
}

function build(repo = new FakeRepository()) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  const db = {
    transaction: () => ({ execute: async (fn: (trx: unknown) => unknown) => fn({}) }),
  } as unknown as Kysely<DB>;
  return {
    repo,
    audit,
    service: new ReviewsService(repo as unknown as ReviewsRepository, audit, db),
  };
}

describe('ReviewsService.createReview', () => {
  it('creates a customer review of the worker', async () => {
    const { service, repo, audit } = build();
    const dto = await service.createReview(customer, BOOKING_ID, { rating: 5, comment: ' Great work ' });

    expect(dto.rating).toBe(5);
    expect(dto.workerId).toBe(WORKER_PROFILE_ID);
    expect(repo.reviews[0]?.revieweeUserId).toBe(WORKER_USER_ID);
    expect(repo.reviews[0]?.comment).toBe('Great work');
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('rejects a review before completion', async () => {
    const { service, repo } = build();
    repo.booking = booking({ status: 'in_progress' });
    await expect(service.createReview(customer, BOOKING_ID, { rating: 5 })).rejects.toMatchObject({
      code: 'REVIEW_NOT_ELIGIBLE',
      status: 409,
    });
    expect(repo.reviews).toHaveLength(0);
  });

  it('rejects a cancelled booking', async () => {
    const { service, repo } = build();
    repo.booking = booking({ status: 'cancelled' });
    await expect(service.createReview(customer, BOOKING_ID, { rating: 5 })).rejects.toMatchObject({
      code: 'REVIEW_NOT_ELIGIBLE',
    });
  });

  it('rejects a non-participant', async () => {
    const { service, repo } = build();
    const stranger = customerPrincipal(unsafeId(OTHER_ID));
    await expect(service.createReview(stranger, BOOKING_ID, { rating: 5 })).rejects.toMatchObject({
      code: 'NOT_A_PARTICIPANT',
      status: 403,
    });
    expect(repo.reviews).toHaveLength(0);
  });

  it('refuses a duplicate review from the same participant', async () => {
    const { service, repo } = build();
    repo.reviews.push(review());
    await expect(service.createReview(customer, BOOKING_ID, { rating: 4 })).rejects.toMatchObject({
      code: 'REVIEW_ALREADY_EXISTS',
      status: 409,
    });
  });

  it('allows the worker a single review of the customer', async () => {
    const { service, repo } = build();
    await service.createReview(worker, BOOKING_ID, { rating: 4 });
    expect(repo.reviews[0]?.revieweeUserId).toBe(CUSTOMER_ID);
  });

  it('rejects an out-of-range rating at the service boundary', async () => {
    const { service } = build();
    for (const rating of [0, 6, 4.5]) {
      await expect(service.createReview(customer, BOOKING_ID, { rating })).rejects.toMatchObject({
        code: 'INVALID_RATING',
        status: 400,
      });
    }
  });

  it('rejects tags it cannot store instead of dropping them', async () => {
    const { service } = build();
    await expect(
      service.createReview(customer, BOOKING_ID, { rating: 5, tags: ['punctual'] }),
    ).rejects.toMatchObject({ code: 'REVIEW_TAGS_UNSUPPORTED', status: 400 });
  });

  it('reports a missing booking as 404', async () => {
    const { service, repo } = build();
    repo.booking = null;
    await expect(service.createReview(customer, BOOKING_ID, { rating: 5 })).rejects.toMatchObject({
      code: 'BOOKING_NOT_FOUND',
      status: 404,
    });
  });

  it('refuses a system principal', async () => {
    const { service } = build();
    await expect(
      service.createReview({ kind: 'system', reason: 'test' }, BOOKING_ID, { rating: 5 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ACTOR', status: 403 });
  });
});

describe('ReviewsService.listWorkerReviews', () => {
  it('lists only published reviews with a cursor', async () => {
    const { service, repo } = build();
    repo.reviews = [review(), review({ id: '33333333-3333-4333-8333-333333333333' }), review({ status: 'hidden' })];
    const page = await service.listWorkerReviews(WORKER_PROFILE_ID, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    expect(repo.publicFilters[0]?.limit).toBe(2);
  });

  it('passes the rating filter through', async () => {
    const { service, repo } = build();
    repo.reviews = [review({ rating: 5 }), review({ id: '33333333-3333-4333-8333-333333333333', rating: 2 })];
    const page = await service.listWorkerReviews(WORKER_PROFILE_ID, { rating: 2 });
    expect(page.items.map((item) => item.rating)).toEqual([5, 2]);
    expect(repo.publicFilters[0]?.rating).toBe(2);
  });

  it('rejects an invalid cursor', async () => {
    const { service } = build();
    await expect(
      service.listWorkerReviews(WORKER_PROFILE_ID, { cursor: 'not-base64!' }),
    ).rejects.toMatchObject({ code: 'INVALID_CURSOR', status: 400 });
  });

  it('reports an unknown worker', async () => {
    const { service, repo } = build();
    repo.profile = null;
    await expect(service.listWorkerReviews(WORKER_PROFILE_ID, {})).rejects.toMatchObject({
      code: 'WORKER_NOT_FOUND',
      status: 404,
    });
  });
});

describe('ReviewsService.adminModerateReview', () => {
  it('hides a review and audits the reason', async () => {
    const { service, repo, audit } = build();
    repo.reviews.push(review());
    const dto = await service.adminModerateReview(admin, REVIEW_ID, {
      decision: 'hide',
      reason: 'abusive language',
      version: 1,
    });
    expect(dto.visibility).toBe('hidden');
    expect(dto.version).toBe(2);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'reviews.hidden' }));
  });

  it('restores a hidden review', async () => {
    const { service, repo } = build();
    repo.reviews.push(review({ status: 'hidden' }));
    const dto = await service.adminModerateReview(admin, REVIEW_ID, {
      decision: 'restore',
      reason: 'appeal upheld',
      version: 2,
    });
    expect(dto.visibility).toBe('visible');
  });

  it('treats a repeated identical decision as a no-op', async () => {
    const { service, repo, audit } = build();
    repo.reviews.push(review({ status: 'hidden' }));
    const dto = await service.adminModerateReview(admin, REVIEW_ID, {
      decision: 'hide',
      reason: 'same decision',
      version: 2,
    });
    expect(dto.visibility).toBe('hidden');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a stale version', async () => {
    const { service, repo } = build();
    repo.reviews.push(review());
    await expect(
      service.adminModerateReview(admin, REVIEW_ID, { decision: 'hide', reason: 'spam', version: 2 }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION', status: 409 });
  });

  it('requires the moderation permission', async () => {
    const { service, repo } = build();
    repo.reviews.push(review());
    await expect(
      service.adminModerateReview(customer, REVIEW_ID, { decision: 'hide', reason: 'spam', version: 1 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
  });

  it('requires a real reason', async () => {
    const { service, repo } = build();
    repo.reviews.push(review());
    await expect(
      service.adminModerateReview(admin, REVIEW_ID, { decision: 'hide', reason: ' x ', version: 1 }),
    ).rejects.toMatchObject({ code: 'INVALID_REASON', status: 400 });
  });

  it('reports a missing review', async () => {
    const { service } = build();
    await expect(
      service.adminModerateReview(admin, REVIEW_ID, { decision: 'hide', reason: 'spam', version: 1 }),
    ).rejects.toMatchObject({ code: 'REVIEW_NOT_FOUND', status: 404 });
  });
});
