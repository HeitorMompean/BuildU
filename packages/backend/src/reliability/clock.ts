import { Injectable } from '@nestjs/common';

/** Injection token for the reliability clock. The composition root binds it. */
export const CLOCK = Symbol.for('hs.reliability.clock');

/**
 * Time is a dependency, not an ambient global: scheduling, leases and expiry
 * are only testable if the caller owns "now". Production code must not call
 * `Date.now()` inside reliability logic.
 */
export interface Clock {
  now(): Date;
}

@Injectable()
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export const systemClock: Clock = new SystemClock();
