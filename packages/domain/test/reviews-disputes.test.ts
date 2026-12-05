import { describe, expect, it } from 'vitest';
import {
  adminPrincipal,
  canTransitionDispute,
  customerPrincipal,
  hasOpenDispute,
  reviewEligibility,
  transitionDispute,
  unsafeId,
  type AdminPermission,
  type BookingId,
  type Dispute,
  type DisputeId,
  type UserId,
  type WorkerId,
} from '../src/index.js';
import { unsafeInstant } from '../src/common/time.js';

const AT = unsafeInstant('2026-01-03T10:00:00.000Z');
const CUSTOMER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3301');
const OTHER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3302');
const WORKER_ID = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3304');
const ADMIN_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3303');
const BOOKING_ID = unsafeId<BookingId>('b3d1f0a2-8c4e-4a91-b7d3-2f6e9c8a1b40');
const DISPUTE_ID = unsafeId<DisputeId>('d3f1a0b2-8c4e-4a91-b7d3-2f6e9c8a1b40');

const customer = customerPrincipal(CUSTOMER_ID);
const worker = { kind: 'worker' as const, userId: WORKER_ID };
const resolver = adminPrincipal(ADMIN_ID, ['disputes:resolve'] as readonly AdminPermission[]);
const reader = adminPrincipal(ADMIN_ID, ['disputes:read'] as readonly AdminPermission[]);

const booking = {
  id: BOOKING_ID,
  state: 'completed' as const,
  customerId: CUSTOMER_ID,
  workerId: WORKER_ID,
};

function makeDispute(overrides: Partial<Dispute> = {}): Dispute {
  return {
    id: DISPUTE_ID,
    bookingId: BOOKING_ID,
    openedBy: CUSTOMER_ID,
    state: 'open',
    version: 1,
    openedAt: AT,
    ...overrides,
  };
}

describe('reviewEligibility', () => {
  it('returns the participant role for each side of a completed booking', () => {
    const asCustomer = reviewEligibility({ booking, reviewer: customer, existingReviews: [] });
    expect(asCustomer.ok).toBe(true);
    if (asCustomer.ok) expect(asCustomer.value).toBe('customer');

    const asWorker = reviewEligibility({ booking, reviewer: worker, existingReviews: [] });
    expect(asWorker.ok).toBe(true);
    if (asWorker.ok) expect(asWorker.value).toBe('worker');
  });

  it('rejects early, non-participant, duplicate, and non-participant roles', () => {
    const early = reviewEligibility({
      booking: { ...booking, state: 'scheduled' },
      reviewer: customer,
      existingReviews: [],
    });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.error.code).toBe('REVIEW_NOT_ELIGIBLE');

    const stranger = reviewEligibility({
      booking,
      reviewer: customerPrincipal(OTHER_ID),
      existingReviews: [],
    });
    expect(stranger.ok).toBe(false);
    if (!stranger.ok) expect(stranger.error.code).toBe('NOT_A_PARTICIPANT');

    const duplicate = reviewEligibility({
      booking,
      reviewer: customer,
      existingReviews: [{ bookingId: BOOKING_ID, reviewerId: CUSTOMER_ID }],
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error.code).toBe('REVIEW_ALREADY_EXISTS');

    const admin = reviewEligibility({ booking, reviewer: resolver, existingReviews: [] });
    expect(admin.ok).toBe(false);
    if (!admin.ok) expect(admin.error.code).toBe('REVIEW_NOT_ELIGIBLE');
  });
});

describe('disputes', () => {
  it('matches the specification edges', () => {
    expect(canTransitionDispute('open', 'under_review')).toBe(true);
    expect(canTransitionDispute('open', 'resolved')).toBe(false);
    expect(canTransitionDispute('closed', 'open')).toBe(false);
  });

  it('requires disputes:resolve for review, not merely disputes:read', () => {
    const denied = transitionDispute(
      makeDispute(),
      { to: 'under_review', expectedVersion: 1 },
      { actor: reader, at: AT },
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN_ACTOR');

    const allowed = transitionDispute(
      makeDispute(),
      { to: 'under_review', expectedVersion: 1 },
      { actor: resolver, at: AT },
    );
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.value.state).toBe('under_review');
  });

  it('requires a resolution summary and stores it', () => {
    const underReview = makeDispute({ state: 'under_review', version: 2 });
    const missing = transitionDispute(
      underReview,
      { to: 'resolved', expectedVersion: 2 },
      { actor: resolver, at: AT },
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('INVALID_DISPUTE_STATE');

    const resolved = transitionDispute(
      underReview,
      { to: 'resolved', expectedVersion: 2, resolution: 'refund agreed' },
      { actor: resolver, at: AT },
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.value.state).toBe('resolved');
      expect(resolved.value.resolution).toBe('refund agreed');
      expect(resolved.value.version).toBe(3);
    }
  });

  it('closes a resolved dispute and treats closed as terminal', () => {
    const resolved = makeDispute({ state: 'resolved', version: 3, resolution: 'agreed' });
    const closed = transitionDispute(
      resolved,
      { to: 'closed', expectedVersion: 3, reason: 'completed' },
      { actor: resolver, at: AT },
    );
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;

    const reopen = transitionDispute(
      closed.value,
      { to: 'under_review', expectedVersion: 4 },
      { actor: resolver, at: AT },
    );
    expect(reopen.ok).toBe(false);
    if (!reopen.ok) expect(reopen.error.code).toBe('TERMINAL_STATE');
  });

  it('rejects stale versions and reports open disputes', () => {
    const stale = transitionDispute(
      makeDispute(),
      { to: 'under_review', expectedVersion: 5 },
      { actor: resolver, at: AT },
    );
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe('STALE_VERSION');

    expect(hasOpenDispute([makeDispute()])).toBe(true);
    expect(hasOpenDispute([makeDispute({ state: 'closed' })])).toBe(false);
  });
});
