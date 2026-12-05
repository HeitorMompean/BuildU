import { Inject, Injectable } from '@nestjs/common';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js, so the bare specifier cannot resolve at
// runtime yet. Fixing that needs the ROOT lease; see the PR blockers.
import {
  hasPermission,
  transitionBooking,
  unsafeId,
  unsafeInstant,
  type Booking,
  type BookingPolicy,
  type BookingState,
  type DomainError,
  type Principal,
} from '@hs/domain/src/index.js';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import type {
  BookingDto,
  BookingPageDto,
  BookingQueryDto,
  BookingTransitionDto,
  CancelBookingDto,
} from './dto/bookings.dto.js';
import { BookingsRepository, type BookingRecord } from './bookings.repository.js';

const DEFAULT_LIMIT = 20;
const DISPUTE_WINDOW_DAYS = 30;
/**
 * Human policy input is not recorded in this round: workers may not cancel on
 * their own and disputes stay disabled until the dispute policy is approved.
 * Both are explicit so enabling them later is a policy edit, not a code hunt.
 */
const BOOKING_POLICY: BookingPolicy = {
  workerMayCancel: false,
  disputePolicyApproved: false,
};

/**
 * R06-G bookings.
 *
 * Payment seam (unchanged from `data-and-api-spec.md` §3): a booking is
 * created `pending_payment` by quote acceptance. Only a trusted `system`
 * principal may move it to `scheduled`, and that call is the hand-off the
 * payment round owns — no payment work, provider call, or browser return URL
 * can reach it here.
 *
 * `bookings` has no started/completed/cancelled timestamps; they are read
 * from the append-only `booking_status_history` instead of adding columns.
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly repo: BookingsRepository,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async listBookings(actor: Principal, query: BookingQueryDto): Promise<BookingPageDto> {
    if (actor.kind !== 'customer' && actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a booking participant may list bookings', 403);
    }
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const rows = await this.repo.listForParticipant(actor.userId, {
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => toBooking(row, this.now())),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async getBooking(actor: Principal, id: string): Promise<BookingDto> {
    const booking = await this.repo.findById(id);
    if (!booking) throw bookingNotFound();
    assertCanView(actor, booking);
    return toBooking(booking, this.now());
  }

  /** Worker starts a scheduled booking; `pending_payment` cannot start. */
  async startBooking(
    actor: Principal,
    id: string,
    body: BookingTransitionDto,
  ): Promise<BookingDto> {
    return this.applyTransition(actor, id, {
      to: 'in_progress',
      expectedVersion: body.version,
      ...(body.note !== undefined ? { reason: body.note } : {}),
    });
  }

  async completeBooking(
    actor: Principal,
    id: string,
    body: BookingTransitionDto,
  ): Promise<BookingDto> {
    return this.applyTransition(actor, id, {
      to: 'completed',
      expectedVersion: body.version,
      ...(body.note !== undefined ? { reason: body.note } : {}),
    });
  }

  async cancelBooking(actor: Principal, id: string, body: CancelBookingDto): Promise<BookingDto> {
    return this.applyTransition(actor, id, {
      to: 'cancelled',
      expectedVersion: body.version,
      reason: body.reason,
    });
  }

  /**
   * Payment-confirmation hand-off. Deliberately not routed: only trusted
   * server-side orchestration with a `system` principal can call it, and it
   * records the transition without performing any payment work.
   */
  async scheduleAfterPayment(
    actor: Principal,
    id: string,
    expectedVersion: number,
    at?: string,
  ): Promise<BookingDto> {
    if (actor.kind !== 'system') {
      throw new AppError('FORBIDDEN', 'only trusted payment confirmation may schedule', 403);
    }
    const transitionAt = at ?? this.now().toISOString();
    // Read the new state after commit: `repo.findById` uses the pool, so a
    // call inside `trx` would return the pre-transaction row.
    const bookingId = await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockById(trx, id);
      if (!locked) throw bookingNotFound();
      const domainBooking = toDomainBooking(locked);
      const transition = transitionBooking(
        domainBooking,
        { to: 'scheduled', expectedVersion },
        { actor, at: unsafeInstant(transitionAt), policy: BOOKING_POLICY },
      );
      if (!transition.ok) throw mapDomainError(transition.error);

      const changed = await this.repo.setStatus(
        trx,
        locked.id,
        expectedVersion,
        'pending_payment',
        'scheduled',
      );
      if (!changed) throw staleBookingVersion();

      await this.repo.appendHistory(trx, {
        bookingId: locked.id,
        fromStatus: 'pending_payment',
        toStatus: 'scheduled',
        actorUserId: null,
        reason: 'payment confirmed by trusted server-side confirmation',
      });
      await this.audit.record({
        actorUserId: null,
        actorType: 'system',
        action: 'bookings.scheduled',
        targetType: 'booking',
        targetId: locked.id,
        metadata: { jobId: locked.jobId },
      });

      return locked.id;
    });

    const updated = await this.repo.findById(bookingId);
    if (!updated) throw bookingNotFound();
    return toBooking(updated, this.now());
  }

  async history(
    actor: Principal,
    id: string,
  ): Promise<readonly { fromStatus: string | null; toStatus: string; reason: string | null; createdAt: string }[]> {
    const booking = await this.repo.findById(id);
    if (!booking) throw bookingNotFound();
    assertCanView(actor, booking);
    const rows = await this.repo.history(id);
    return rows.map((row) => ({
      fromStatus: row.fromStatus,
      toStatus: row.toStatus,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  private async applyTransition(
    actor: Principal,
    id: string,
    command: { to: BookingState; expectedVersion: number; reason?: string },
  ): Promise<BookingDto> {
    const at = this.now();
    await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockById(trx, id);
      if (!locked) throw bookingNotFound();

      // Deny a stranger before the state machine runs: a 409 about the
      // booking's state would otherwise leak it to a non-participant.
      const isCustomerOwner = actor.kind === 'customer' && actor.userId === locked.customerId;
      const isAssignedWorker = actor.kind === 'worker' && actor.userId === locked.workerUserId;
      if (!isCustomerOwner && !isAssignedWorker && !hasPermission(actor, 'jobs:manage')) {
        throw new AppError('FORBIDDEN_ACTOR', 'not a participant of this booking', 403);
      }

      const transition = transitionBooking(toDomainBooking(locked), command, {
        actor,
        at: unsafeInstant(at.toISOString()),
        policy: BOOKING_POLICY,
      });
      if (!transition.ok) throw mapDomainError(transition.error);

      const changed = await this.repo.setStatus(
        trx,
        locked.id,
        command.expectedVersion,
        locked.status,
        command.to,
      );
      if (!changed) throw staleBookingVersion();

      await this.repo.appendHistory(trx, {
        bookingId: locked.id,
        fromStatus: locked.status,
        toStatus: command.to,
        actorUserId: actor.kind === 'system' ? null : actor.userId,
        reason: command.reason ?? null,
      });
      await this.audit.record({
        actorUserId: actor.kind === 'system' ? null : actor.userId,
        actorType: hasPermission(actor, 'jobs:manage') ? 'admin' : 'user',
        action: `bookings.${command.to}`,
        targetType: 'booking',
        targetId: locked.id,
        metadata: { jobId: locked.jobId, previousStatus: locked.status },
      });
    });

    const updated = await this.repo.findById(id);
    if (!updated) throw bookingNotFound();
    // Evaluate against the post-commit clock: `startedAt`/`completedAt` come from
    // `booking_status_history.created_at`, which the database writes inside the
    // transaction, so the pre-transaction `at` can be older than them and make
    // `disputeEligible` (a non-negative age) flicker to false.
    return toBooking(updated, this.now());
  }
}

function bookingNotFound(): AppError {
  return new AppError('BOOKING_NOT_FOUND', 'booking not found', 404);
}

function staleBookingVersion(): AppError {
  return new AppError('STALE_VERSION', 'booking version is stale', 409);
}

function assertCanView(actor: Principal, booking: BookingRecord): void {
  const isCustomer = actor.kind !== 'system' && actor.userId === booking.customerId;
  const isWorker = actor.kind === 'worker' && actor.userId === booking.workerUserId;
  const isAdmin = hasPermission(actor, 'jobs:read') || hasPermission(actor, 'jobs:manage');
  if (!isCustomer && !isWorker && !isAdmin) {
    throw new AppError('FORBIDDEN', 'not a participant of this booking', 403);
  }
}

/**
 * The domain aggregate identifies the worker by user id (what the actor
 * carries); the database row keeps the worker-profile id for assignment.
 */
function toDomainBooking(booking: {
  readonly id: string;
  readonly jobId: string;
  readonly quoteId?: string;
  readonly customerId: string;
  readonly workerUserId: string;
  readonly status: string;
  readonly version: number;
  readonly scheduledStart: Date;
  readonly scheduledEnd: Date;
}): Booking {
  return {
    id: unsafeId(booking.id),
    jobId: unsafeId(booking.jobId),
    quoteId: unsafeId(booking.quoteId ?? '00000000-0000-4000-8000-000000000000'),
    customerId: unsafeId(booking.customerId),
    workerId: unsafeId(booking.workerUserId),
    state: booking.status as BookingState,
    version: booking.version,
    scheduledStart: unsafeInstant(booking.scheduledStart.toISOString()),
    scheduledEnd: unsafeInstant(booking.scheduledEnd.toISOString()),
  };
}

function mapDomainError(error: DomainError): AppError {
  const status =
    error.code === 'FORBIDDEN_ACTOR' || error.code === 'NOT_A_PARTICIPANT'
      ? 403
      : error.code === 'PAYMENT_CONFIRMATION_REQUIRED'
        ? 403
        : error.code === 'INVALID_SCHEDULE'
          ? 400
          : 409;
  return new AppError(error.code, error.message, status);
}

function isDisputeEligible(booking: BookingRecord, at: Date): boolean {
  if (booking.status !== 'completed' || booking.completedAt === null) return false;
  const ageMs = at.getTime() - booking.completedAt.getTime();
  return ageMs >= 0 && ageMs <= DISPUTE_WINDOW_DAYS * 86_400_000;
}

function toBooking(booking: BookingRecord, at: Date): BookingDto {
  return {
    id: booking.id,
    jobId: booking.jobId,
    quoteId: booking.quoteId,
    customerId: booking.customerId,
    workerId: booking.workerId,
    status: booking.status as BookingDto['status'],
    total: { amountMinor: booking.amountMinor, currency: booking.currency },
    scheduledStartAt: booking.scheduledStart.toISOString(),
    scheduledEndAt: booking.scheduledEnd.toISOString(),
    startedAt: booking.startedAt ? booking.startedAt.toISOString() : null,
    completedAt: booking.completedAt ? booking.completedAt.toISOString() : null,
    cancelledAt: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
    disputeEligible: isDisputeEligible(booking, at),
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
    version: booking.version,
  };
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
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
