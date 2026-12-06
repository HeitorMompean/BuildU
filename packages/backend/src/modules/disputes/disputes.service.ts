import { Inject, Injectable } from '@nestjs/common';
import {
  transitionDispute,
  unsafeId,
  unsafeInstant,
  hasPermission,
  type BookingId,
  type Dispute,
  type DisputeId,
  type DisputeState,
  type DomainError,
  type Principal,
  type UserId,
} from '@hs/domain';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import type {
  AdminDisputeQueryDto,
  CreateDisputeDto,
  DisputeDto,
  DisputePageDto,
  ResolveDisputeDto,
} from './dto/disputes.dto.js';
import {
  DisputesRepository,
  type AdminDisputeListFilter,
  type DisputeBookingRecord,
  type DisputeRecord,
} from './disputes.repository.js';

const DEFAULT_LIMIT = 20;
/** Mirrors the booking aggregate's dispute window (`bookings.service`). */
export const DISPUTE_WINDOW_DAYS = 30;
const RESOLUTION_OUTCOMES = ['customer', 'worker', 'split', 'no_action'] as const;
type DisputeOutcome = (typeof RESOLUTION_OUTCOMES)[number];

/**
 * R09-C disputes.
 *
 * Schema limits reported in the PR (no DB/contract lease):
 * - Migration `0014` has no evidence table, so submitted media ids are
 *   authorised (owner, purpose, not rejected) but not persisted; the response
 *   lists no evidence rather than pretending it was stored.
 * - It has no version column either: the optimistic version is the append-only
 *   `dispute_events` count, read under the dispute row lock.
 * - There is no resolution-outcome column, so the outcome is recorded in the
 *   `resolved` event's JSON note (admin-only; participants never see events)
 *   while the human summary stays in `resolution_summary`.
 */
@Injectable()
export class DisputesService {
  constructor(
    private readonly repo: DisputesRepository,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  async openDispute(
    actor: Principal,
    bookingId: string,
    body: CreateDisputeDto,
  ): Promise<DisputeDto> {
    const actorUserId = requireUserId(actor);
    const booking = await this.repo.findBooking(bookingId);
    if (!booking) throw new AppError('BOOKING_NOT_FOUND', 'booking not found', 404);

    assertParticipant(actor, booking, actorUserId);
    assertEligibleBooking(booking, new Date());

    const evidenceIds = [...new Set(body.evidenceMediaIds ?? [])];
    if (evidenceIds.length > 0) {
      const assets = await this.repo.findEvidenceAssets(evidenceIds, actorUserId);
      const usable = assets.filter((asset) => asset.status !== 'rejected');
      // One rejection covers the whole request: naming the offending id would
      // tell the caller whether someone else's asset exists.
      if (usable.length !== evidenceIds.length) {
        throw new AppError(
          'UNOWNED_EVIDENCE',
          'every evidence item must be an image you uploaded for a dispute',
          403,
        );
      }
    }

    const disputeId = await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockBooking(trx, bookingId);
      if (!locked) throw new AppError('BOOKING_NOT_FOUND', 'booking not found', 404);
      if (locked.disputeId !== null) throw disputeAlreadyOpen();
      if (locked.status !== 'completed') {
        throw new AppError('DISPUTE_NOT_ELIGIBLE', 'a dispute requires a completed booking', 409);
      }

      const inserted = await this.repo.insertDispute(trx, {
        bookingId,
        openedByUserId: actorUserId,
        reason: body.reason,
      });
      await this.repo.appendEvent(trx, {
        disputeId: inserted.id,
        fromStatus: null,
        toStatus: 'open',
        actorUserId,
        // The description is the customer/worker's own account of the problem.
        note: body.description,
      });
      const linked = await this.repo.setBookingDispute(trx, bookingId, inserted.id);
      if (!linked) throw disputeAlreadyOpen();
      return inserted.id;
    });

    await this.audit.record({
      actorUserId,
      actorType: 'user',
      action: 'disputes.opened',
      targetType: 'dispute',
      targetId: disputeId,
      metadata: { bookingId, reason: body.reason, evidenceCount: evidenceIds.length },
    });

    return toDispute(await this.requireDispute(disputeId));
  }

  /** Participant-only read; unrelated users are refused, not 404-redirected. */
  async getDispute(actor: Principal, id: string): Promise<DisputeDto> {
    const dispute = await this.requireDispute(id);
    const booking = await this.repo.findBooking(dispute.bookingId);
    if (!booking) throw new AppError('BOOKING_NOT_FOUND', 'booking not found', 404);

    const isAdmin = hasPermission(actor, 'disputes:read');
    if (!isAdmin) assertParticipant(actor, booking, requireUserId(actor));
    return toDispute(dispute);
  }

  async adminListDisputes(actor: Principal, query: AdminDisputeQueryDto): Promise<DisputePageDto> {
    requirePermission(actor, 'disputes:read');
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const filter: AdminDisputeListFilter = {
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    };
    const rows = await this.repo.listForAdmin(filter);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toDispute),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async adminGetDispute(actor: Principal, id: string): Promise<DisputeDto> {
    requirePermission(actor, 'disputes:read');
    return toDispute(await this.requireDispute(id));
  }

  /**
   * Admin resolution. A dispute still `open` is moved to `under_review` in the
   * same transaction (the domain only allows open -> under_review -> resolved),
   * so the caller sees one action and two audited events. No money moves and
   * the booking status is untouched.
   */
  async adminResolveDispute(
    actor: Principal,
    id: string,
    body: ResolveDisputeDto,
  ): Promise<DisputeDto> {
    requirePermission(actor, 'disputes:resolve');
    const actorUserId = requireUserId(actor);
    const outcome = body.outcome;
    if (!RESOLUTION_OUTCOMES.includes(outcome)) {
      throw new AppError('INVALID_OUTCOME', 'unknown resolution outcome', 400);
    }
    const summary = body.summary.trim();
    if (summary.length < 20) {
      throw new AppError('INVALID_RESOLUTION', 'a resolution summary is required', 400);
    }

    await withTransaction(this.db, async (trx) => {
      const current = await this.repo.lockById(trx, id);
      if (!current) throw new AppError('DISPUTE_NOT_FOUND', 'dispute not found', 404);

      const events = await this.repo.countEvents(trx, id);
      if (events !== current.version || body.version !== events) {
        throw new AppError('STALE_VERSION', 'the dispute changed since this view', 409);
      }

      const at = unsafeInstant(new Date().toISOString());
      let state = current.status as DisputeState;
      let version = events;
      const domainDispute: Dispute = {
        id: unsafeId<DisputeId>(id),
        bookingId: unsafeId<BookingId>(current.bookingId),
        openedBy: unsafeId<UserId>(current.openedByUserId),
        state,
        version,
        openedAt: unsafeInstant(current.createdAt.toISOString()),
      };

      if (state === 'open') {
        const review = transitionDispute(
          domainDispute,
          { to: 'under_review', expectedVersion: version },
          { actor, at },
        );
        if (!review.ok) throw mapDomainError(review.error);
        const moved = await this.repo.transition(trx, id, 'open', {
          to: 'under_review',
          actorUserId,
          note: null,
        });
        if (!moved) throw stale();
        await this.repo.appendEvent(trx, {
          disputeId: id,
          fromStatus: 'open',
          toStatus: 'under_review',
          actorUserId,
          note: null,
        });
        state = 'under_review';
        version += 1;
      }

      const resolution = transitionDispute(
        { ...domainDispute, state, version },
        { to: 'resolved', expectedVersion: version, resolution: summary },
        { actor, at },
      );
      if (!resolution.ok) throw mapDomainError(resolution.error);

      const moved = await this.repo.transition(trx, id, state, {
        to: 'resolved',
        actorUserId,
        note: JSON.stringify({ outcome }),
        resolution: { summary, resolvedByUserId: actorUserId },
      });
      if (!moved) throw stale();
      await this.repo.appendEvent(trx, {
        disputeId: id,
        fromStatus: state,
        toStatus: 'resolved',
        actorUserId,
        note: JSON.stringify({ outcome }),
      });
    });

    await this.audit.record({
      actorUserId,
      actorType: 'admin',
      action: 'disputes.resolved',
      targetType: 'dispute',
      targetId: id,
      metadata: { outcome, bookingStatusUntouched: true, refundsIssued: false },
    });

    return toDispute(await this.requireDispute(id));
  }

  private async requireDispute(id: string): Promise<DisputeRecord> {
    const dispute = await this.repo.findById(id);
    if (!dispute) throw new AppError('DISPUTE_NOT_FOUND', 'dispute not found', 404);
    return dispute;
  }
}

function requireUserId(actor: Principal): string {
  if (actor.kind === 'system') {
    throw new AppError('FORBIDDEN_ACTOR', 'a system principal cannot open or resolve disputes', 403);
  }
  return actor.userId;
}

function requirePermission(actor: Principal, permission: 'disputes:read' | 'disputes:resolve'): void {
  if (!hasPermission(actor, permission)) {
    throw new AppError('FORBIDDEN', `the ${permission} permission is required`, 403);
  }
}

function assertParticipant(
  actor: Principal,
  booking: Pick<DisputeBookingRecord, 'customerId' | 'workerUserId'>,
  userId: string,
): void {
  const isCustomer = actor.kind === 'customer' && userId === booking.customerId;
  const isWorker = actor.kind === 'worker' && userId === booking.workerUserId;
  if (!isCustomer && !isWorker) {
    throw new AppError('FORBIDDEN', 'only a booking participant may access this dispute', 403);
  }
}

function assertEligibleBooking(booking: DisputeBookingRecord, at: Date): void {
  if (booking.status !== 'completed') {
    throw new AppError('DISPUTE_NOT_ELIGIBLE', 'a dispute requires a completed booking', 409);
  }
  if (booking.completedAt === null) {
    throw new AppError('DISPUTE_NOT_ELIGIBLE', 'the booking has no completion date', 409);
  }
  const ageMs = at.getTime() - booking.completedAt.getTime();
  if (ageMs < 0 || ageMs > DISPUTE_WINDOW_DAYS * 86_400_000) {
    throw new AppError('DISPUTE_WINDOW_CLOSED', 'the dispute window for this booking has closed', 409);
  }
  if (booking.disputeId !== null) throw disputeAlreadyOpen();
}

function disputeAlreadyOpen(): AppError {
  return new AppError('DISPUTE_ALREADY_OPEN', 'this booking already has an open dispute', 409);
}

function stale(): AppError {
  return new AppError('STALE_VERSION', 'the dispute changed since this view', 409);
}

function mapDomainError(error: DomainError): AppError {
  const status =
    error.code === 'FORBIDDEN_ACTOR' || error.code === 'NOT_A_PARTICIPANT'
      ? 403
      : error.code === 'INVALID_DISPUTE_STATE'
        ? 400
        : 409;
  return new AppError(error.code, error.message, status);
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
}

function parseOutcome(note: string | null): DisputeOutcome {
  if (!note) return 'no_action';
  try {
    const parsed: unknown = JSON.parse(note);
    if (typeof parsed === 'object' && parsed !== null) {
      const outcome = (parsed as { outcome?: unknown }).outcome;
      if (typeof outcome === 'string' && (RESOLUTION_OUTCOMES as readonly string[]).includes(outcome)) {
        return outcome as DisputeOutcome;
      }
    }
  } catch {
    // An unstructured note cannot be trusted as an outcome.
  }
  return 'no_action';
}

function toDispute(dispute: DisputeRecord): DisputeDto {
  const resolved = dispute.status === 'resolved' || dispute.status === 'closed';
  return {
    id: dispute.id,
    bookingId: dispute.bookingId,
    openedBy: dispute.openedByUserId,
    status: dispute.status as DisputeDto['status'],
    reason: dispute.reason as DisputeDto['reason'],
    description: dispute.description ?? '',
    // No evidence table exists in migration 0014; ids are authorised at intake
    // but cannot be stored or returned yet.
    evidence: [],
    resolution:
      resolved && dispute.resolutionSummary && dispute.resolvedAt && dispute.resolvedByUserId
        ? {
            outcome: parseOutcome(dispute.resolutionNote),
            summary: dispute.resolutionSummary,
            resolvedAt: dispute.resolvedAt.toISOString(),
            resolvedBy: dispute.resolvedByUserId,
          }
        : null,
    createdAt: dispute.createdAt.toISOString(),
    updatedAt: dispute.updatedAt.toISOString(),
    version: dispute.version,
  };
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
