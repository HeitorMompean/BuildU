import type { UserId } from '../common/ids.js';
import { fail, type Result, ok } from '../common/result.js';
import type { Instant } from '../common/time.js';
import type { Principal } from '../identity/roles.js';
import type { Quote, QuoteState } from './quote.js';

/**
 * Quote lifecycle (`data-and-api-spec.md` §3):
 *
 *   draft -> submitted -> accepted
 *   submitted -> rejected | withdrawn | expired | superseded
 *
 * A submitted quote is immutable except for controlled status changes.
 */
export const QUOTE_TRANSITIONS: Record<QuoteState, readonly QuoteState[]> = {
  draft: ['submitted'],
  submitted: ['accepted', 'rejected', 'withdrawn', 'expired', 'superseded'],
  accepted: [],
  rejected: [],
  withdrawn: [],
  expired: [],
  superseded: [],
};

export function canTransitionQuote(from: QuoteState, to: QuoteState): boolean {
  return QUOTE_TRANSITIONS[from].includes(to);
}

export function isExpiredAt(at: Instant, expiresAt: Instant): boolean {
  return Date.parse(at) >= Date.parse(expiresAt);
}

export interface QuoteTransitionCommand {
  readonly to: QuoteState;
  /** Optimistic-concurrency token the caller read; stale values are rejected. */
  readonly expectedVersion: number;
  readonly reason?: string;
}

export interface QuoteTransitionContext {
  readonly actor: Principal;
  readonly at: Instant;
  /** Customer who owns the job the quote responds to; required to accept/reject. */
  readonly jobCustomerId?: UserId;
}

/**
 * Applies one quote transition. Acceptance is authorized only for the job
 * owner and is rejected at or after the expiry boundary. `expired` is a system
 * transition and only valid once the expiry instant has passed.
 */
export function transitionQuote(
  quote: Quote,
  command: QuoteTransitionCommand,
  context: QuoteTransitionContext,
): Result<Quote> {
  if (!Number.isSafeInteger(command.expectedVersion) || command.expectedVersion !== quote.version) {
    return fail('STALE_VERSION', 'quote version does not match the expected version', {
      expected: command.expectedVersion,
      actual: quote.version,
    });
  }

  if (!canTransitionQuote(quote.state, command.to)) {
    const terminal = QUOTE_TRANSITIONS[quote.state].length === 0;
    return terminal
      ? fail('TERMINAL_STATE', 'a terminal quote cannot transition', { state: quote.state })
      : fail('INVALID_TRANSITION', 'quote transition is not allowed', {
          from: quote.state,
          to: command.to,
        });
  }

  const to = command.to;

  if (to === 'accepted' || to === 'rejected') {
    if (context.jobCustomerId === undefined) {
      return fail('FORBIDDEN_ACTOR', 'quote acceptance requires the job owner in context');
    }
    const isOwner =
      (context.actor.kind === 'customer' || context.actor.kind === 'worker') &&
      context.actor.userId === context.jobCustomerId;
    if (!isOwner) {
      return fail('FORBIDDEN_ACTOR', 'only the job owner may accept or reject a quote', {
        role: context.actor.kind,
      });
    }
  }

  if (to === 'accepted' && isExpiredAt(context.at, quote.expiresAt)) {
    return fail('QUOTE_EXPIRED', 'the quote expired at its expiry instant', {
      expiresAt: quote.expiresAt,
    });
  }

  if (to === 'expired' && !isExpiredAt(context.at, quote.expiresAt)) {
    return fail('QUOTE_NOT_EXPIRED', 'a quote cannot expire before its expiry instant', {
      expiresAt: quote.expiresAt,
    });
  }

  if (to === 'submitted' || to === 'withdrawn') {
    const isQuoteWorker =
      context.actor.kind === 'worker' && context.actor.userId === quote.workerId;
    if (!isQuoteWorker) {
      return fail('FORBIDDEN_ACTOR', 'only the quoting worker may submit or withdraw', {
        role: context.actor.kind,
      });
    }
  }

  if (to === 'expired' || to === 'superseded') {
    if (context.actor.kind !== 'system') {
      return fail('FORBIDDEN_ACTOR', 'expiry and supersession are system transitions', {
        role: context.actor.kind,
      });
    }
  }

  return ok({ ...quote, state: to, version: quote.version + 1 });
}
