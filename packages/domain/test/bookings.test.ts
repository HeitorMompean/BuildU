import { describe, expect, it } from 'vitest';
import {
  adminPrincipal,
  associateDispute,
  canTransitionBooking,
  customerPrincipal,
  systemPrincipal,
  transitionBooking,
  unsafeId,
  validateSchedule,
  workerPrincipal,
  type AdminPermission,
  type Booking,
  type DisputeId,
  type UserId,
  type WorkerId,
} from '../src/index.js';
import { unsafeInstant } from '../src/common/time.js';

const START = unsafeInstant('2026-01-02T09:00:00.000Z');
const END = unsafeInstant('2026-01-02T12:00:00.000Z');
const BEFORE = unsafeInstant('2026-01-01T10:00:00.000Z');
const DURING = unsafeInstant('2026-01-02T10:00:00.000Z');

const CUSTOMER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3301');
const OTHER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3302');
const WORKER_ID = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3304');
const OTHER_WORKER = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3305');
const ADMIN_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3303');
const DISPUTE_ID = unsafeId<DisputeId>('d3f1a0b2-8c4e-4a91-b7d3-2f6e9c8a1b40');

const customer = customerPrincipal(CUSTOMER_ID);
const worker = workerPrincipal(WORKER_ID);
const system = systemPrincipal('payment confirmed');
const manager = adminPrincipal(ADMIN_ID, ['jobs:manage'] as readonly AdminPermission[]);

function makeBooking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: unsafeId('b3d1f0a2-8c4e-4a91-b7d3-2f6e9c8a1b40') as Booking['id'],
    jobId: unsafeId('6ba7b810-9dad-41d1-80b4-00c04fd430c8') as Booking['jobId'],
    quoteId: unsafeId('9f1d4a52-3c4b-4f8e-9b2a-7d6c5e4f3a21') as Booking['quoteId'],
    customerId: CUSTOMER_ID,
    workerId: WORKER_ID,
    state: 'pending_payment',
    version: 1,
    scheduledStart: START,
    scheduledEnd: END,
    ...overrides,
  };
}

describe('booking transition table', () => {
  it('matches the specification edges', () => {
    expect(canTransitionBooking('pending_payment', 'scheduled')).toBe(true);
    expect(canTransitionBooking('pending_payment', 'completed')).toBe(false);
    expect(canTransitionBooking('completed', 'disputed')).toBe(true);
    expect(canTransitionBooking('cancelled', 'scheduled')).toBe(false);
    expect(canTransitionBooking('disputed', 'completed')).toBe(false);
  });
});

describe('validateSchedule', () => {
  it('requires a future, ordered window', () => {
    expect(validateSchedule(START, END, BEFORE).ok).toBe(true);
    expect(validateSchedule(END, START, BEFORE).ok).toBe(false);
    expect(validateSchedule(START, END, DURING).ok).toBe(false);
  });
});

describe('transitionBooking', () => {
  it('does not let a client schedule a booking; trusted confirmation may', () => {
    const byCustomer = transitionBooking(
      makeBooking(),
      { to: 'scheduled', expectedVersion: 1 },
      { actor: customer, at: BEFORE },
    );
    expect(byCustomer.ok).toBe(false);
    if (!byCustomer.ok) expect(byCustomer.error.code).toBe('PAYMENT_CONFIRMATION_REQUIRED');

    const bySystem = transitionBooking(
      makeBooking(),
      { to: 'scheduled', expectedVersion: 1 },
      { actor: system, at: BEFORE },
    );
    expect(bySystem.ok).toBe(true);
    if (bySystem.ok) expect(bySystem.value.state).toBe('scheduled');
  });

  it('allows only the assigned worker (or an admin) to start and complete', () => {
    const scheduled = makeBooking({ state: 'scheduled', version: 2 });
    const otherWorker = transitionBooking(
      scheduled,
      { to: 'in_progress', expectedVersion: 2 },
      { actor: workerPrincipal(OTHER_WORKER), at: DURING },
    );
    expect(otherWorker.ok).toBe(false);
    if (!otherWorker.ok) expect(otherWorker.error.code).toBe('FORBIDDEN_ACTOR');

    const started = transitionBooking(
      scheduled,
      { to: 'in_progress', expectedVersion: 2 },
      { actor: worker, at: DURING },
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const earlyCompletion = transitionBooking(
      started.value,
      { to: 'completed', expectedVersion: 3 },
      { actor: worker, at: BEFORE },
    );
    expect(earlyCompletion.ok).toBe(false);
    if (!earlyCompletion.ok) expect(earlyCompletion.error.code).toBe('INVALID_SCHEDULE');

    const completed = transitionBooking(
      started.value,
      { to: 'completed', expectedVersion: 3 },
      { actor: worker, at: DURING },
    );
    expect(completed.ok).toBe(true);

    const byAdmin = transitionBooking(
      scheduled,
      { to: 'in_progress', expectedVersion: 2 },
      { actor: manager, at: DURING },
    );
    expect(byAdmin.ok).toBe(true);
  });

  it('allows the customer to cancel but not an unrelated customer', () => {
    const booking = makeBooking({ state: 'scheduled', version: 2 });
    const stranger = transitionBooking(
      booking,
      { to: 'cancelled', expectedVersion: 2 },
      { actor: customerPrincipal(OTHER_ID), at: BEFORE },
    );
    expect(stranger.ok).toBe(false);

    const customerCancel = transitionBooking(
      booking,
      { to: 'cancelled', expectedVersion: 2 },
      { actor: customer, at: BEFORE },
    );
    expect(customerCancel.ok).toBe(true);
  });

  it('denies worker cancellation by default and allows it only with policy', () => {
    const booking = makeBooking({ state: 'scheduled', version: 2 });
    const denied = transitionBooking(
      booking,
      { to: 'cancelled', expectedVersion: 2 },
      { actor: worker, at: BEFORE },
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN_ACTOR');

    const allowed = transitionBooking(
      booking,
      { to: 'cancelled', expectedVersion: 2 },
      { actor: worker, at: BEFORE, policy: { workerMayCancel: true } },
    );
    expect(allowed.ok).toBe(true);
  });

  it('requires an approved dispute policy and a participant', () => {
    const completed = makeBooking({ state: 'completed', version: 4 });
    const withoutPolicy = transitionBooking(
      completed,
      { to: 'disputed', expectedVersion: 4 },
      { actor: customer, at: DURING },
    );
    expect(withoutPolicy.ok).toBe(false);
    if (!withoutPolicy.ok) {
      expect(withoutPolicy.error.code).toBe('DISPUTE_POLICY_NOT_APPROVED');
    }

    const stranger = transitionBooking(
      completed,
      { to: 'disputed', expectedVersion: 4 },
      {
        actor: customerPrincipal(OTHER_ID),
        at: DURING,
        policy: { disputePolicyApproved: true },
      },
    );
    expect(stranger.ok).toBe(false);
    if (!stranger.ok) expect(stranger.error.code).toBe('NOT_A_PARTICIPANT');

    const allowed = transitionBooking(
      completed,
      { to: 'disputed', expectedVersion: 4 },
      { actor: customer, at: DURING, policy: { disputePolicyApproved: true } },
    );
    expect(allowed.ok).toBe(true);
  });

  it('rejects stale versions and terminal states', () => {
    const stale = transitionBooking(
      makeBooking(),
      { to: 'scheduled', expectedVersion: 9 },
      { actor: system, at: BEFORE },
    );
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe('STALE_VERSION');

    const terminal = transitionBooking(
      makeBooking({ state: 'cancelled' }),
      { to: 'scheduled', expectedVersion: 1 },
      { actor: system, at: BEFORE },
    );
    expect(terminal.ok).toBe(false);
    if (!terminal.ok) expect(terminal.error.code).toBe('TERMINAL_STATE');
  });
});

describe('associateDispute', () => {
  it('associates one dispute with a completed booking and keeps its status', () => {
    const completed = makeBooking({ state: 'completed', version: 4 });
    const linked = associateDispute(completed, DISPUTE_ID);
    expect(linked.ok).toBe(true);
    if (linked.ok) {
      expect(linked.value.state).toBe('completed');
      expect(linked.value.disputeId).toBe(DISPUTE_ID);
      expect(linked.value.version).toBe(5);
    }

    const duplicate = associateDispute(
      makeBooking({ state: 'completed', version: 4, disputeId: DISPUTE_ID }),
      DISPUTE_ID,
    );
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error.code).toBe('DISPUTE_ALREADY_OPEN');

    const early = associateDispute(makeBooking({ state: 'scheduled' }), DISPUTE_ID);
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.error.code).toBe('BOOKING_NOT_COMPLETED');
  });
});
