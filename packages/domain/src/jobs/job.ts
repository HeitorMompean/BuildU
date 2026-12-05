import type { BookingId, JobId, UserId } from '../common/ids.js';
import type { Instant } from '../common/time.js';

/**
 * Job aggregate and its lifecycle.
 *
 * States and edges are exactly those in `data-and-api-spec.md` §3. The
 * `booked -> cancelled` and `accepted -> voided` transitions proposed in
 * ADR 0004 are deliberately absent: that ADR is Proposed and unimplemented.
 */
export const JOB_STATES = [
  'draft',
  'open',
  'matching',
  'awaiting_quote_selection',
  'booked',
  'closed',
  'cancelled',
  'expired',
] as const;

export type JobState = (typeof JOB_STATES)[number];

export const TERMINAL_JOB_STATES = ['closed', 'cancelled', 'expired'] as const;
export type TerminalJobState = (typeof TERMINAL_JOB_STATES)[number];

export interface Job {
  readonly id: JobId;
  readonly customerId: UserId;
  readonly state: JobState;
  readonly version: number;
  /** Currency fixed when the job is created; every quote must match it. */
  readonly currency: string;
}

export interface BookingSnapshot {
  readonly id: BookingId;
  readonly state: string;
  readonly version: number;
}

export function isTerminalJobState(state: JobState): state is TerminalJobState {
  return (TERMINAL_JOB_STATES as readonly string[]).includes(state);
}

export function isJobState(value: unknown): value is JobState {
  return typeof value === 'string' && (JOB_STATES as readonly string[]).includes(value);
}

/** Monotonic optimistic-concurrency token; every mutation increments it. */
export function assertExpectedVersion(current: number, expected: number): boolean {
  return Number.isSafeInteger(expected) && expected === current;
}

export interface ScheduledWindow {
  readonly start: Instant;
  readonly end: Instant;
}
