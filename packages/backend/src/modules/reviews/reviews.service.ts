import { Inject, Injectable } from '@nestjs/common';
import {
  hasPermission,
  reviewEligibility,
  unsafeId,
  type BookingState,
  type DomainError,
  type Principal,
} from '@hs/domain';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import type {
  AdminReviewDto,
  AdminReviewPageDto,
  CreateReviewDto,
  ReviewDto,
  ReviewModerationDto,
  ReviewPageDto,
  ReviewQueryDto,
} from './dto/reviews.dto.js';
import {
  ReviewsRepository,
  type AdminReviewListFilter,
  type ReviewListFilter,
  type ReviewRecord,
} from './reviews.repository.js';

const DEFAULT_LIMIT = 20;
const MAX_COMMENT = 2000;

/**
 * R09-C reviews.
 *
 * Limits reported in the PR (no DB/contract lease):
 * - `reviews` has no tags column, so a non-empty `tags` array is rejected
 *   rather than silently discarded.
 * - It also has no `version` column: the admin version is derived from
 *   visibility (published = 1, hidden = 2), and moderation compare-and-sets on
 *   `status`. Repeated hide/restore cycles reuse the same version numbers.
 * - The public worker aggregate is computed here but cannot be returned:
 *   `ReviewPageDto` has no aggregate field and worker rating lives on
 *   `worker_profiles`, which this module does not own.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly repo: ReviewsRepository,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  async createReview(
    actor: Principal,
    bookingId: string,
    body: CreateReviewDto,
  ): Promise<ReviewDto> {
    const reviewerId = requireUserId(actor);
    if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
      throw new AppError('INVALID_RATING', 'rating must be an integer from 1 to 5', 400);
    }
    const comment = normaliseComment(body.comment);
    if (body.tags && body.tags.length > 0) {
      throw new AppError('REVIEW_TAGS_UNSUPPORTED', 'review tags are not stored by this schema yet', 400);
    }

    const booking = await this.repo.findBooking(bookingId);
    if (!booking) throw new AppError('BOOKING_NOT_FOUND', 'booking not found', 404);

    const existing = await this.repo.findReviewerReview(bookingId, reviewerId);
    const eligibility = reviewEligibility({
      booking: {
        id: unsafeId(bookingId),
        state: booking.status as BookingState,
        customerId: unsafeId(booking.customerId),
        workerId: unsafeId(booking.workerUserId),
      },
      reviewer: actor,
      existingReviews: existing
        ? [{ bookingId: unsafeId(bookingId), reviewerId: unsafeId(reviewerId) }]
        : [],
    });
    if (!eligibility.ok) throw mapDomainError(eligibility.error);

    const revieweeUserId =
      eligibility.value === 'customer' ? booking.workerUserId : booking.customerId;

    const review = await withTransaction(this.db, (trx) =>
      this.repo.insertReview(trx, {
        bookingId,
        reviewerUserId: reviewerId,
        revieweeUserId,
        rating: body.rating,
        comment,
      }),
    );
    if (!review) {
      // The unique index won the race with another submit from this reviewer.
      throw new AppError('REVIEW_ALREADY_EXISTS', 'this participant already reviewed the booking', 409);
    }

    await this.audit.record({
      actorUserId: reviewerId,
      actorType: 'user',
      action: 'reviews.created',
      targetType: 'review',
      targetId: review.id,
      metadata: { bookingId, rating: body.rating },
    });

    return toReview(review);
  }

  /** Public list; a hidden review is never returned here. */
  async listWorkerReviews(workerId: string, query: ReviewQueryDto): Promise<ReviewPageDto> {
    const profile = await this.repo.findWorkerProfile(workerId);
    if (!profile) throw new AppError('WORKER_NOT_FOUND', 'worker not found', 404);

    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const filter: ReviewListFilter = {
      ...(query.rating === undefined ? {} : { rating: query.rating }),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    };
    const rows = await this.repo.listPublishedForWorker(profile.userId, filter);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toReview),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async adminListReviews(actor: Principal, query: ReviewQueryDto): Promise<AdminReviewPageDto> {
    requirePermission(actor, 'reviews:moderate');
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const filter: AdminReviewListFilter = {
      ...(query.rating === undefined ? {} : { rating: query.rating }),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    };
    const rows = await this.repo.listForAdmin(filter);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toAdminReview),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  /**
   * Hide or restore a review. The reason is mandatory and audited. A repeated
   * identical decision is a no-op, so a retried request cannot flip state back.
   */
  async adminModerateReview(
    actor: Principal,
    id: string,
    body: ReviewModerationDto,
  ): Promise<AdminReviewDto> {
    requirePermission(actor, 'reviews:moderate');
    const reason = body.reason.trim();
    if (reason.length < 3) throw new AppError('INVALID_REASON', 'a reason is required', 400);

    const review = await this.repo.findById(id);
    if (!review) throw new AppError('REVIEW_NOT_FOUND', 'review not found', 404);

    const target = body.decision === 'hide' ? 'hidden' : 'published';
    if (review.status === target) return toAdminReview(review);

    if (visibilityVersion(review.status) !== body.version) {
      throw new AppError('STALE_VERSION', 'the review changed since this view', 409);
    }

    const changed = await withTransaction(this.db, (trx) =>
      this.repo.setStatus(trx, id, review.status, target),
    );
    if (!changed) {
      throw new AppError('STALE_VERSION', 'the review changed since this view', 409);
    }

    await this.audit.record({
      actorUserId: requireUserId(actor),
      actorType: 'admin',
      action: body.decision === 'hide' ? 'reviews.hidden' : 'reviews.restored',
      targetType: 'review',
      targetId: id,
      metadata: { reason, bookingId: review.bookingId, from: review.status, to: target },
    });

    const updated = await this.repo.findById(id);
    if (!updated) throw new AppError('REVIEW_NOT_FOUND', 'review not found', 404);
    return toAdminReview(updated);
  }

  async aggregate(workerId: string): Promise<{ average: number | null; count: number }> {
    const profile = await this.repo.findWorkerProfile(workerId);
    if (!profile) throw new AppError('WORKER_NOT_FOUND', 'worker not found', 404);
    return this.repo.aggregateForWorker(profile.userId);
  }
}

function requireUserId(actor: Principal): string {
  if (actor.kind === 'system') {
    throw new AppError('FORBIDDEN_ACTOR', 'a system principal cannot review or moderate', 403);
  }
  return actor.userId;
}

function requirePermission(actor: Principal, permission: 'reviews:moderate'): void {
  if (!hasPermission(actor, permission)) {
    throw new AppError('FORBIDDEN', 'the reviews:moderate permission is required', 403);
  }
}

function normaliseComment(comment: string | undefined): string | null {
  if (comment === undefined) return null;
  const trimmed = comment.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_COMMENT) {
    throw new AppError('INVALID_COMMENT', 'comment is too long', 400);
  }
  return trimmed;
}

function mapDomainError(error: DomainError): AppError {
  const status =
    error.code === 'NOT_A_PARTICIPANT' || error.code === 'FORBIDDEN_ACTOR'
      ? 403
      : error.code === 'REVIEW_NOT_ELIGIBLE'
        ? 409
        : 409;
  return new AppError(error.code, error.message, status);
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
}

/** Derived because the schema has no version column (DB lease). */
function visibilityVersion(status: string): number {
  return status === 'hidden' ? 2 : 1;
}

function toReview(review: ReviewRecord): ReviewDto {
  return {
    id: review.id,
    // The public contract identifies a worker by profile id. A worker reviewing
    // a customer has no profile for the reviewee, so the user id is used.
    workerId: review.workerProfileId ?? review.revieweeUserId,
    rating: review.rating,
    comment: review.comment,
    reviewerDisplayName: review.reviewerDisplayName,
    tags: [],
    createdAt: review.createdAt.toISOString(),
  };
}

function toAdminReview(review: ReviewRecord): AdminReviewDto {
  return {
    ...toReview(review),
    bookingId: review.bookingId,
    reviewerId: review.reviewerUserId,
    visibility: review.status === 'hidden' ? 'hidden' : 'visible',
    version: visibilityVersion(review.status),
  };
}

function encodeCursor(value: { createdAt: string; id: string }): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const createdAt = record['createdAt'];
    const id = record['id'];
    if (typeof createdAt !== 'string' || typeof id !== 'string') return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}
