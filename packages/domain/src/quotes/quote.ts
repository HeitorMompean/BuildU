import type { BookingId, JobId, QuoteId, WorkerId } from '../common/ids.js';
import type { Money } from '../common/money.js';
import { fail, type Result, ok } from '../common/result.js';
import type { Instant } from '../common/time.js';
import type { Booking } from '../bookings/booking.js';
import type { Job } from '../jobs/job.js';
import type { Principal } from '../identity/roles.js';
import { isExpiredAt } from './quote-transitions.js';

/**
 * Quote aggregate. Transitions live in `quote-transitions.ts`; the
 * `accepted -> voided` transition proposed in ADR 0004 is intentionally absent.
 */
export const QUOTE_STATES = [
  'draft',
  'submitted',
  'accepted',
  'rejected',
  'withdrawn',
  'expired',
  'superseded',
] as const;

export type QuoteState = (typeof QUOTE_STATES)[number];

export const TERMINAL_QUOTE_STATES = [
  'accepted',
  'rejected',
  'withdrawn',
  'expired',
  'superseded',
] as const;

export interface Quote {
  readonly id: QuoteId;
  readonly jobId: JobId;
  readonly workerId: WorkerId;
  readonly state: QuoteState;
  readonly version: number;
  readonly amount: Money;
  readonly expiresAt: Instant;
}

export function isTerminalQuoteState(state: QuoteState): boolean {
  return (TERMINAL_QUOTE_STATES as readonly string[]).includes(state);
}

export interface AcceptQuoteInput {
  readonly job: Job;
  readonly quote: Quote;
  readonly competingQuotes: readonly Quote[];
  readonly actor: Principal;
  readonly at: Instant;
  readonly bookingId: BookingId;
  readonly schedule: { readonly start: Instant; readonly end: Instant };
  readonly expectedJobVersion: number;
  readonly expectedQuoteVersion: number;
}

export interface AcceptQuoteResult {
  readonly job: Job;
  readonly quote: Quote;
  readonly booking: Booking;
  readonly supersededQuotes: readonly Quote[];
}

/**
 * Deterministic customer acceptance: quote accepted + competitors superseded +
 * job booked + one `pending_payment` booking in a single domain result.
 *
 * Concurrency is enforced by version tokens and by requiring the job to still
 * be `awaiting_quote_selection`; a second acceptance applied to the updated
 * state is rejected instead of producing a second booking.
 */
export function acceptQuote(input: AcceptQuoteInput): Result<AcceptQuoteResult> {
  const { job, quote, competingQuotes, actor, at, schedule } = input;

  if (input.expectedJobVersion !== job.version || input.expectedQuoteVersion !== quote.version) {
    return fail('STALE_VERSION', 'job or quote version is stale', {
      jobVersion: job.version,
      quoteVersion: quote.version,
    });
  }

  if (job.state === 'booked') {
    return fail('JOB_ALREADY_BOOKED', 'the job already has an accepted quote');
  }
  if (job.state !== 'awaiting_quote_selection') {
    return fail('JOB_NOT_ACCEPTING_QUOTES', 'the job is not accepting quote selection', {
      state: job.state,
    });
  }
  if (quote.jobId !== job.id) {
    return fail('INVALID_ID', 'quote does not belong to this job');
  }
  if (quote.state !== 'submitted') {
    return fail('QUOTE_NOT_SUBMITTED', 'only a submitted quote can be accepted', {
      state: quote.state,
    });
  }
  if (isExpiredAt(at, quote.expiresAt)) {
    return fail('QUOTE_EXPIRED', 'the quote expired at its expiry instant', {
      expiresAt: quote.expiresAt,
    });
  }
  if (quote.amount.currency !== job.currency) {
    return fail('CURRENCY_MISMATCH', 'quote currency must match the job currency', {
      job: job.currency,
      quote: quote.amount.currency,
    });
  }
  if (!(Date.parse(schedule.start) < Date.parse(schedule.end))) {
    return fail('INVALID_SCHEDULE', 'schedule start must be strictly before its end');
  }

  const isOwner = actor.kind === 'customer' && actor.userId === job.customerId;
  if (!isOwner) {
    return fail('FORBIDDEN_ACTOR', 'only the job owner may accept a quote', {
      role: actor.kind,
    });
  }

  const superseded = competingQuotes
    .filter((other) => other.id !== quote.id && other.state === 'submitted')
    .map((other) => ({ ...other, state: 'superseded' as const, version: other.version + 1 }));

  const acceptedQuote: Quote = { ...quote, state: 'accepted', version: quote.version + 1 };
  const bookedJob: Job = { ...job, state: 'booked', version: job.version + 1 };

  const booking: Booking = {
    id: input.bookingId,
    jobId: job.id,
    quoteId: quote.id,
    customerId: job.customerId,
    workerId: quote.workerId,
    state: 'pending_payment',
    version: 1,
    scheduledStart: schedule.start,
    scheduledEnd: schedule.end,
  };

  return ok({ job: bookedJob, quote: acceptedQuote, booking, supersededQuotes: superseded });
}
