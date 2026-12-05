import { describe, expect, it } from 'vitest';
import {
  acceptQuote,
  canTransitionQuote,
  customerPrincipal,
  money,
  systemPrincipal,
  transitionQuote,
  unsafeId,
  workerPrincipal,
  type BookingId,
  type Job,
  type JobId,
  type Quote,
  type QuoteId,
  type UserId,
  type WorkerId,
} from '../src/index.js';
import { unsafeInstant } from '../src/common/time.js';

const AT = unsafeInstant('2026-01-01T10:00:00.000Z');
const EXPIRY = unsafeInstant('2026-01-01T12:00:00.000Z');
const START = unsafeInstant('2026-01-02T09:00:00.000Z');
const END = unsafeInstant('2026-01-02T12:00:00.000Z');

const CUSTOMER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3301');
const OTHER_CUSTOMER = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3302');
const WORKER_ID = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3304');
const OTHER_WORKER = unsafeId<WorkerId>('3f2504e0-4f89-41d3-9a0c-0305e82c3305');
const JOB_ID = unsafeId<JobId>('6ba7b810-9dad-41d1-80b4-00c04fd430c8');
const OTHER_JOB = unsafeId<JobId>('6ba7b810-9dad-41d1-80b4-00c04fd430c9');
const QUOTE_ID = unsafeId<QuoteId>('9f1d4a52-3c4b-4f8e-9b2a-7d6c5e4f3a21');
const OTHER_QUOTE = unsafeId<QuoteId>('9f1d4a52-3c4b-4f8e-9b2a-7d6c5e4f3a22');
const BOOKING_ID = unsafeId<BookingId>('b3d1f0a2-8c4e-4a91-b7d3-2f6e9c8a1b40');

const customer = customerPrincipal(CUSTOMER_ID);
const worker = workerPrincipal(WORKER_ID);
const system = systemPrincipal('test');

function usd(amount: string) {
  const result = money(amount, 'USD');
  if (!result.ok) throw new Error('fixture money');
  return result.value;
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: JOB_ID,
    customerId: CUSTOMER_ID,
    state: 'awaiting_quote_selection',
    version: 3,
    currency: 'USD',
    ...overrides,
  };
}

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: QUOTE_ID,
    jobId: JOB_ID,
    workerId: WORKER_ID,
    state: 'submitted',
    version: 2,
    amount: usd('50000'),
    expiresAt: EXPIRY,
    ...overrides,
  };
}

describe('quote transition table', () => {
  it('matches the specification edges and has no void transition', () => {
    expect(canTransitionQuote('draft', 'submitted')).toBe(true);
    expect(canTransitionQuote('submitted', 'accepted')).toBe(true);
    expect(canTransitionQuote('accepted', 'voided' as never)).toBe(false);
    expect(canTransitionQuote('accepted', 'rejected')).toBe(false);
  });
});

describe('transitionQuote', () => {
  it('lets the quoting worker submit a draft', () => {
    const draft = makeQuote({ state: 'draft', version: 1 });
    const result = transitionQuote(draft, { to: 'submitted', expectedVersion: 1 }, { actor: worker, at: AT });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.version).toBe(2);
  });

  it('rejects submission by another worker', () => {
    const draft = makeQuote({ state: 'draft', version: 1 });
    const result = transitionQuote(
      draft,
      { to: 'submitted', expectedVersion: 1 },
      { actor: workerPrincipal(OTHER_WORKER), at: AT },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('FORBIDDEN_ACTOR');
  });

  it('lets only the job owner accept and expires at the boundary', () => {
    const quote = makeQuote();
    const stranger = transitionQuote(
      quote,
      { to: 'accepted', expectedVersion: 2 },
      { actor: customerPrincipal(OTHER_CUSTOMER), at: AT, jobCustomerId: CUSTOMER_ID },
    );
    expect(stranger.ok).toBe(false);

    const atBoundary = transitionQuote(
      quote,
      { to: 'accepted', expectedVersion: 2 },
      { actor: customer, at: EXPIRY, jobCustomerId: CUSTOMER_ID },
    );
    expect(atBoundary.ok).toBe(false);
    if (!atBoundary.ok) expect(atBoundary.error.code).toBe('QUOTE_EXPIRED');

    const accepted = transitionQuote(
      quote,
      { to: 'accepted', expectedVersion: 2 },
      { actor: customer, at: AT, jobCustomerId: CUSTOMER_ID },
    );
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.value.state).toBe('accepted');

    const twice = transitionQuote(
      accepted.ok ? accepted.value : quote,
      { to: 'accepted', expectedVersion: 3 },
      { actor: customer, at: AT, jobCustomerId: CUSTOMER_ID },
    );
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.error.code).toBe('TERMINAL_STATE');
  });

  it('does not expire before the expiry instant and allows system expiry after it', () => {
    const quote = makeQuote();
    const early = transitionQuote(
      quote,
      { to: 'expired', expectedVersion: 2 },
      { actor: system, at: AT },
    );
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.error.code).toBe('QUOTE_NOT_EXPIRED');

    const late = transitionQuote(
      quote,
      { to: 'expired', expectedVersion: 2 },
      { actor: system, at: EXPIRY },
    );
    expect(late.ok).toBe(true);

    const byCustomer = transitionQuote(
      quote,
      { to: 'superseded', expectedVersion: 2 },
      { actor: customer, at: AT },
    );
    expect(byCustomer.ok).toBe(false);
    if (!byCustomer.ok) expect(byCustomer.error.code).toBe('FORBIDDEN_ACTOR');
  });

  it('rejects a stale version', () => {
    const result = transitionQuote(
      makeQuote(),
      { to: 'withdrawn', expectedVersion: 1 },
      { actor: worker, at: AT },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('STALE_VERSION');
  });
});

describe('acceptQuote', () => {
  const input = {
    job: makeJob(),
    quote: makeQuote(),
    competingQuotes: [
      makeQuote({ id: OTHER_QUOTE, workerId: OTHER_WORKER, state: 'submitted', version: 4 }),
      makeQuote({ id: unsafeId<QuoteId>('9f1d4a52-3c4b-4f8e-9b2a-7d6c5e4f3a23'), state: 'withdrawn' }),
    ],
    actor: customer,
    at: AT,
    bookingId: BOOKING_ID,
    schedule: { start: START, end: END },
    expectedJobVersion: 3,
    expectedQuoteVersion: 2,
  };

  it('accepts one quote, supersedes competitors, books the job, and creates a pending booking', () => {
    const result = acceptQuote(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.job.state).toBe('booked');
    expect(result.value.job.version).toBe(4);
    expect(result.value.quote.state).toBe('accepted');
    expect(result.value.quote.version).toBe(3);
    expect(result.value.supersededQuotes.map((quote) => quote.id)).toEqual([OTHER_QUOTE]);
    expect(result.value.booking).toMatchObject({
      jobId: JOB_ID,
      quoteId: QUOTE_ID,
      customerId: CUSTOMER_ID,
      workerId: WORKER_ID,
      state: 'pending_payment',
      version: 1,
    });
  });

  it('rejects a second acceptance after the job is booked', () => {
    const first = acceptQuote(input);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = acceptQuote({
      ...input,
      job: first.value.job,
      quote: makeQuote({ id: OTHER_QUOTE, workerId: OTHER_WORKER }),
      expectedJobVersion: 4,
      expectedQuoteVersion: 2,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe('JOB_ALREADY_BOOKED');
  });

  it('rejects stale versions, non-owners, expired quotes, currency mismatch, and bad schedules', () => {
    const stale = acceptQuote({ ...input, expectedJobVersion: 2 });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe('STALE_VERSION');

    const notOwner = acceptQuote({ ...input, actor: worker });
    expect(notOwner.ok).toBe(false);
    if (!notOwner.ok) expect(notOwner.error.code).toBe('FORBIDDEN_ACTOR');

    const expired = acceptQuote({ ...input, at: EXPIRY });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error.code).toBe('QUOTE_EXPIRED');

    const badCurrency = acceptQuote({
      ...input,
      quote: makeQuote({ amount: { amountMinor: '50000', currency: 'EUR' } }),
    });
    expect(badCurrency.ok).toBe(false);
    if (!badCurrency.ok) expect(badCurrency.error.code).toBe('CURRENCY_MISMATCH');

    const badSchedule = acceptQuote({ ...input, schedule: { start: END, end: START } });
    expect(badSchedule.ok).toBe(false);
    if (!badSchedule.ok) expect(badSchedule.error.code).toBe('INVALID_SCHEDULE');

    const wrongJob = acceptQuote({ ...input, quote: makeQuote({ jobId: OTHER_JOB }) });
    expect(wrongJob.ok).toBe(false);
    if (!wrongJob.ok) expect(wrongJob.error.code).toBe('INVALID_ID');

    const notSubmitted = acceptQuote({ ...input, quote: makeQuote({ state: 'draft' }) });
    expect(notSubmitted.ok).toBe(false);
    if (!notSubmitted.ok) expect(notSubmitted.error.code).toBe('QUOTE_NOT_SUBMITTED');

    const wrongState = acceptQuote({ ...input, job: makeJob({ state: 'open' }) });
    expect(wrongState.ok).toBe(false);
    if (!wrongState.ok) expect(wrongState.error.code).toBe('JOB_NOT_ACCEPTING_QUOTES');
  });
});
