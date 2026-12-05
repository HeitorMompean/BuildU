import { describe, expect, it } from 'vitest';
import {
  adminPrincipal,
  customerPrincipal,
  systemPrincipal,
  unsafeId,
  type AdminPermission,
  type Job,
  type UserId,
  type WorkerId,
} from '../src/index.js';
import {
  JOB_TRANSITIONS,
  canTransitionJob,
  transitionJob,
} from '../src/jobs/job-transitions.js';
import { isTerminalJobState } from '../src/jobs/job.js';
import { unsafeInstant } from '../src/common/time.js';

const AT = unsafeInstant('2026-01-01T10:00:00.000Z');
const CUSTOMER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3301');
const OTHER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3302');
const ADMIN_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3303');
const WORKER_ID = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3304');

const customer = customerPrincipal(CUSTOMER_ID);

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: unsafeId('6ba7b810-9dad-41d1-80b4-00c04fd430c8') as Job['id'],
    customerId: CUSTOMER_ID,
    state: 'draft',
    version: 1,
    currency: 'USD',
    ...overrides,
  };
}

describe('job transition table', () => {
  it('matches the specification edges', () => {
    expect(JOB_TRANSITIONS.draft).toEqual(['open', 'cancelled']);
    expect(JOB_TRANSITIONS.awaiting_quote_selection).toEqual(['booked', 'cancelled', 'expired']);
    expect(JOB_TRANSITIONS.booked).toEqual(['closed']);
    expect(canTransitionJob('draft', 'open')).toBe(true);
    expect(canTransitionJob('draft', 'booked')).toBe(false);
    expect(canTransitionJob('closed', 'open')).toBe(false);
    expect(isTerminalJobState('cancelled')).toBe(true);
    expect(isTerminalJobState('booked')).toBe(false);
  });
});

describe('transitionJob', () => {
  it('lets the owning customer publish a draft', () => {
    const job = makeJob();
    const result = transitionJob(job, { to: 'open', expectedVersion: 1 }, { actor: customer, at: AT });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.state).toBe('open');
      expect(result.value.version).toBe(2);
    }
  });

  it('rejects a stale expected version', () => {
    const result = transitionJob(
      makeJob(),
      { to: 'open', expectedVersion: 7 },
      { actor: customer, at: AT },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('STALE_VERSION');
  });

  it('rejects invalid edges and terminal states', () => {
    const invalid = transitionJob(
      makeJob(),
      { to: 'booked', expectedVersion: 1, hasActiveAssignment: true },
      { actor: systemPrincipal('test'), at: AT },
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('INVALID_TRANSITION');

    const terminal = transitionJob(
      makeJob({ state: 'closed' }),
      { to: 'cancelled', expectedVersion: 1 },
      { actor: systemPrincipal('test'), at: AT },
    );
    expect(terminal.ok).toBe(false);
    if (!terminal.ok) expect(terminal.error.code).toBe('TERMINAL_STATE');
  });

  it('forbids a non-owner customer and allows the owner to cancel', () => {
    const job = makeJob({ state: 'open' });
    const stranger = customerPrincipal(OTHER_ID);
    const denied = transitionJob(job, { to: 'cancelled', expectedVersion: 1 }, { actor: stranger, at: AT });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN_ACTOR');

    const allowed = transitionJob(job, { to: 'cancelled', expectedVersion: 1 }, { actor: customer, at: AT });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.value.state).toBe('cancelled');
  });

  it('keeps matching transitions to the system or an authorized admin', () => {
    const job = makeJob({ state: 'open' });
    const denied = transitionJob(job, { to: 'matching', expectedVersion: 1 }, { actor: customer, at: AT });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN_ACTOR');

    const system = transitionJob(
      job,
      { to: 'matching', expectedVersion: 1 },
      { actor: systemPrincipal('opportunity scan'), at: AT },
    );
    expect(system.ok).toBe(true);

    const readOnlyAdmin = adminPrincipal(ADMIN_ID, ['jobs:read'] as readonly AdminPermission[]);
    const deniedAdmin = transitionJob(job, { to: 'matching', expectedVersion: 1 }, { actor: readOnlyAdmin, at: AT });
    expect(deniedAdmin.ok).toBe(false);

    const manager = adminPrincipal(ADMIN_ID, ['jobs:manage'] as readonly AdminPermission[]);
    const allowedAdmin = transitionJob(job, { to: 'matching', expectedVersion: 1 }, { actor: manager, at: AT });
    expect(allowedAdmin.ok).toBe(true);
  });

  it('refuses to book a job without an active assignment', () => {
    const job = makeJob({ state: 'awaiting_quote_selection' });
    const withoutAssignment = transitionJob(
      job,
      { to: 'booked', expectedVersion: 1 },
      { actor: systemPrincipal('accept'), at: AT },
    );
    expect(withoutAssignment.ok).toBe(false);
    if (!withoutAssignment.ok) expect(withoutAssignment.error.code).toBe('ASSIGNMENT_MISMATCH');

    const withAssignment = transitionJob(
      job,
      { to: 'booked', expectedVersion: 1, hasActiveAssignment: true },
      { actor: systemPrincipal('accept'), at: AT },
    );
    expect(withAssignment.ok).toBe(true);
  });

  it('does not let a worker or a customer book a job directly', () => {
    const job = makeJob({ state: 'awaiting_quote_selection' });
    const worker = { kind: 'worker' as const, userId: WORKER_ID };
    const asWorker = transitionJob(job, { to: 'booked', expectedVersion: 1, hasActiveAssignment: true }, { actor: worker, at: AT });
    expect(asWorker.ok).toBe(false);
    const asCustomer = transitionJob(job, { to: 'booked', expectedVersion: 1, hasActiveAssignment: true }, { actor: customer, at: AT });
    expect(asCustomer.ok).toBe(false);
  });

  it('does not implement the proposed ADR 0004 booked -> cancelled edge', () => {
    const job = makeJob({ state: 'booked' });
    const result = transitionJob(job, { to: 'cancelled', expectedVersion: 1 }, { actor: systemPrincipal('test'), at: AT });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_TRANSITION');
  });
});
