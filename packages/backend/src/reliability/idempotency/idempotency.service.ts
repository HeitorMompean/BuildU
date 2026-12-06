import { Inject, Injectable, Optional } from '@nestjs/common';

import { AppError } from '../../common/errors/app-error.js';
import { CLOCK, systemClock, type Clock } from '../clock.js';
import { requestFingerprint } from './fingerprint.js';
import {
  IdempotencyRepository,
  type BeginOutcome,
  type StoredResponse,
} from './idempotency.repository.js';

export const DEFAULT_IDEMPOTENCY_LEASE_MS = 30_000;
export const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60_000;

export interface IdempotentResult<T> {
  readonly replayed: boolean;
  readonly status: number;
  readonly body: T;
}

/**
 * Request idempotency.
 *
 * Contract:
 * - `(scope, key)` identifies the request; `scope` must include the caller
 *   identity and route, never a client-supplied id alone.
 * - Same key + same payload replays the stored safe response exactly once.
 * - Same key + different payload is a 409 conflict; another request's body is
 *   never returned.
 * - A crashed request keeps its lease for `leaseMs`; after that it is
 *   retryable. Completed responses live until `expiresAt`.
 * - Only safe, already-authorized response bodies belong here. Never store
 *   tokens, payment payloads or anything the caller is not allowed to replay.
 */
@Injectable()
export class IdempotencyService {
  constructor(
    private readonly repo: IdempotencyRepository,
    @Optional() @Inject(CLOCK) private readonly clock: Clock = systemClock,
  ) {}

  fingerprint(payload: unknown): string {
    return requestFingerprint(payload);
  }

  async begin(input: {
    readonly scope: string;
    readonly key: string;
    readonly payload: unknown;
    readonly leaseMs?: number;
    readonly ttlMs?: number;
  }): Promise<BeginOutcome> {
    if (input.scope.length < 1 || input.scope.length > 200) {
      throw new AppError('INVALID_IDEMPOTENCY_SCOPE', 'scope must be 1-200 characters', 400);
    }
    if (input.key.length < 1 || input.key.length > 200) {
      throw new AppError('INVALID_IDEMPOTENCY_KEY', 'idempotency key must be 1-200 characters', 400);
    }
    const now = this.clock.now();
    return this.repo.begin({
      scope: input.scope,
      key: input.key,
      fingerprint: requestFingerprint(input.payload),
      now,
      lockedUntil: new Date(now.getTime() + (input.leaseMs ?? DEFAULT_IDEMPOTENCY_LEASE_MS)),
      expiresAt: new Date(now.getTime() + (input.ttlMs ?? DEFAULT_IDEMPOTENCY_TTL_MS)),
    });
  }

  async complete(input: {
    readonly scope: string;
    readonly key: string;
    readonly payload: unknown;
    readonly response: StoredResponse;
  }): Promise<void> {
    const record = await this.repo.find(input.scope, input.key);
    if (!record) throw new AppError('IDEMPOTENCY_NOT_FOUND', 'idempotency record missing', 409);
    if (record.requestFingerprint !== requestFingerprint(input.payload)) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 'idempotency key reused with a different payload', 409);
    }
    await this.repo.complete({ id: record.id, response: input.response, now: this.clock.now() });
  }

  async fail(scope: string, key: string): Promise<void> {
    const record = await this.repo.find(scope, key);
    if (!record) return;
    await this.repo.fail({ id: record.id, now: this.clock.now() });
  }

  /**
   * Runs `work` under an idempotency key. A replay returns the stored body; a
   * conflict or live in-flight request raises a 409 AppError. A thrown work
   * error marks the record failed so a retry is allowed.
   */
  async execute<T>(
    input: {
      readonly scope: string;
      readonly key: string;
      readonly payload: unknown;
      readonly leaseMs?: number;
      readonly ttlMs?: number;
    },
    work: () => Promise<StoredResponse & { body: T }>,
  ): Promise<IdempotentResult<T>> {
    const outcome = await this.begin(input);
    if (outcome.kind === 'replay') {
      return { replayed: true, status: outcome.response.status, body: outcome.response.body as T };
    }
    if (outcome.kind === 'conflict') {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 'idempotency key reused with a different payload', 409);
    }
    if (outcome.kind === 'in_flight') {
      throw new AppError('IDEMPOTENCY_IN_FLIGHT', 'a request with this key is still in progress', 409);
    }

    try {
      const response = await work();
      await this.complete({ ...input, response: { status: response.status, body: response.body } });
      return { replayed: false, status: response.status, body: response.body };
    } catch (error) {
      await this.fail(input.scope, input.key);
      throw error;
    }
  }

  async purgeExpired(limit = 500): Promise<number> {
    return this.repo.purgeExpired({ now: this.clock.now(), limit });
  }
}
