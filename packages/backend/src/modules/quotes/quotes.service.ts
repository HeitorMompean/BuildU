import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js, so the bare specifier cannot resolve at
// runtime yet. Fixing that needs the ROOT lease; see the PR blockers.
import {
  acceptQuote as acceptQuoteDomain,
  hasPermission,
  transitionQuote,
  unsafeId,
  unsafeInstant,
  type DomainError,
  type Job,
  type Principal,
  type Quote,
  type QuoteState,
} from '@hs/domain/src/index.js';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import type {
  AcceptQuoteDto,
  AdminQuoteDto,
  AdminQuotePageDto,
  AdminQuoteQueryDto,
  CreateQuoteDto,
  QuoteAcceptedDto,
  QuoteDto,
  QuotePageDto,
  QuoteQueryDto,
  RejectQuoteDto,
  WithdrawQuoteDto,
} from './dto/quotes.dto.js';
import {
  QuotesRepository,
  type QuoteJobRecord,
  type QuoteLineItemInput,
  type QuoteListFilter,
  type QuoteRecord,
} from './quotes.repository.js';

const DEFAULT_LIMIT = 20;
const MAX_QUOTE_MINOR = 9223372036854775807n;
const UNIT_AMOUNT_PATTERN = /^\d{1,15}$/;
const ACCEPTING_JOB_STATUSES: readonly string[] = ['matching', 'awaiting_quote_selection'];

/**
 * R06-G quotes.
 *
 * Policy/schema gaps worked around here (reported in the PR):
 *
 * 1. `quotes` has no message, decision-reason, or decided-at column and no
 *    status-history table, so `message`/`decidedAt` are reported as null and
 *    reasons are audited instead of stored (DB lease).
 * 2. There is no stored idempotency record (a later migration owns it);
 *    submission is protected by the draft status and optimistic version, and
 *    acceptance by the job-row lock plus two partial unique indexes.
 * 3. No payment exists in this round: acceptance creates one
 *    `pending_payment` booking and nothing moves it to `scheduled`.
 */
@Injectable()
export class QuotesService {
  constructor(
    private readonly repo: QuotesRepository,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  protected now(): Date {
    return new Date();
  }

  /** Creates or replaces the caller's draft; submitted quotes are immutable. */
  async saveDraft(actor: Principal, jobId: string, body: CreateQuoteDto): Promise<QuoteDto> {
    const prepared = await this.prepareQuote(actor, jobId, body);
    const quoteId = await withTransaction(this.db, async (trx) => {
      const draft = await this.repo.upsertDraft(trx, prepared.insert);
      if (!draft) throw quoteAlreadySubmitted();
      await this.repo.replaceLineItems(trx, draft.id, prepared.insert.lineItems);
      return draft.id;
    });
    return this.getQuote(actor, quoteId);
  }

  /** POST /v1/worker/jobs/{jobId}/quotes: prepare, persist, and submit. */
  async submitQuote(actor: Principal, jobId: string, body: CreateQuoteDto): Promise<QuoteDto> {
    const prepared = await this.prepareQuote(actor, jobId, body);
    const quoteId = await withTransaction(this.db, async (trx) => {
      const draft = await this.repo.upsertDraft(trx, prepared.insert);
      if (!draft) throw quoteAlreadySubmitted();
      await this.repo.replaceLineItems(trx, draft.id, prepared.insert.lineItems);

      const { totalMinor, itemCount } = await this.repo.sumLineItems(trx, draft.id);
      if (itemCount !== prepared.insert.lineItems.length) {
        throw new AppError('INVALID_QUOTE_TOTAL', 'quote line items were not persisted', 500);
      }
      if (totalMinor !== prepared.insert.totalMinor) {
        throw new AppError('INVALID_QUOTE_TOTAL', 'quote total does not match its line items', 409);
      }

      const submitted = await this.repo.submit(trx, draft.id, draft.version);
      if (!submitted) throw staleQuoteVersion();
      return draft.id;
    });
    return this.getQuote(actor, quoteId);
  }

  async listJobQuotes(
    actor: Principal,
    jobId: string,
    query: QuoteQueryDto,
  ): Promise<QuotePageDto> {
    const job = await this.repo.findJob(jobId);
    if (!job) throw jobNotFound();
    const isOwner = actor.kind !== 'system' && actor.userId === job.customerId;
    const isAdmin = hasPermission(actor, 'jobs:read');
    if (!isOwner && !isAdmin) {
      throw new AppError('FORBIDDEN', 'only the job owner may list its quotes', 403);
    }
    return this.listWithFilter(query, (filter) => this.repo.listForJob(jobId, filter));
  }

  async listMyQuotes(actor: Principal, query: QuoteQueryDto): Promise<QuotePageDto> {
    if (actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a worker may list own quotes', 403);
    }
    const worker = await this.requireWorkerProfile(actor.userId);
    return this.listWithFilter(query, (filter) => this.repo.listForWorker(worker.workerId, filter));
  }

  async getQuote(actor: Principal, id: string): Promise<QuoteDto> {
    const quote = await this.repo.findById(id);
    if (!quote) throw quoteNotFound();
    const job = await this.repo.findJob(quote.jobId);
    if (!job) throw jobNotFound();
    const isOwner = actor.kind !== 'system' && actor.userId === job.customerId;
    const isWorker = actor.kind === 'worker' && actor.userId === quote.workerUserId;
    const isAdmin = hasPermission(actor, 'jobs:read');
    if (!isOwner && !isWorker && !isAdmin) {
      throw new AppError('FORBIDDEN', 'not a participant of this quote', 403);
    }
    return toQuote(quote);
  }

  async rejectQuote(actor: Principal, id: string, body: RejectQuoteDto): Promise<QuoteDto> {
    // Read the new state after the transaction commits: `repo.findById` is
    // bound to the pool, so calling it inside `trx` would see the old row.
    const quoteId = await withTransaction(this.db, async (trx) => {
      const quote = await this.repo.lockById(trx, id);
      if (!quote) throw quoteNotFound();
      const job = await this.repo.lockJob(trx, quote.jobId);
      if (!job) throw jobNotFound();

      const transition = transitionQuote(
        toDomainQuote(quote),
        { to: 'rejected', expectedVersion: body.version, reason: body.reason },
        {
          actor,
          at: unsafeInstant(this.now().toISOString()),
          jobCustomerId: unsafeId(job.customerId),
        },
      );
      if (!transition.ok) throw mapDomainError(transition.error);

      const changed = await this.repo.setStatus(
        trx,
        quote.id,
        body.version,
        'submitted',
        'rejected',
      );
      if (!changed) throw staleQuoteVersion();

      await this.audit.record({
        actorUserId: actor.kind === 'system' ? null : actor.userId,
        actorType: 'user',
        action: 'quotes.rejected',
        targetType: 'quote',
        targetId: quote.id,
        // `quotes` has no decision-reason column; the reason is audited only.
        metadata: { reason: body.reason, jobId: quote.jobId, totalMinor: quote.totalMinor },
      });

      return quote.id;
    });

    const updated = await this.repo.findById(quoteId);
    if (!updated) throw quoteNotFound();
    return toQuote(updated);
  }

  async withdrawQuote(
    actor: Principal,
    id: string,
    body: WithdrawQuoteDto,
  ): Promise<QuoteDto> {
    const quoteId = await withTransaction(this.db, async (trx) => {
      const quote = await this.repo.lockById(trx, id);
      if (!quote) throw quoteNotFound();

      const transition = transitionQuote(
        toDomainQuote(quote),
        { to: 'withdrawn', expectedVersion: body.version, ...(body.reason !== undefined ? { reason: body.reason } : {}) },
        { actor, at: unsafeInstant(this.now().toISOString()) },
      );
      if (!transition.ok) throw mapDomainError(transition.error);

      const changed = await this.repo.setStatus(
        trx,
        quote.id,
        body.version,
        'submitted',
        'withdrawn',
      );
      if (!changed) throw staleQuoteVersion();

      await this.audit.record({
        actorUserId: actor.kind === 'system' ? null : actor.userId,
        actorType: 'user',
        action: 'quotes.withdrawn',
        targetType: 'quote',
        targetId: quote.id,
        metadata: { reason: body.reason ?? null, jobId: quote.jobId },
      });

      return quote.id;
    });

    const updated = await this.repo.findById(quoteId);
    if (!updated) throw quoteNotFound();
    return toQuote(updated);
  }

  /**
   * Accepts exactly one quote for a job. Lock order is job row, then quote
   * rows in id order, so two acceptances serialize. The partial unique indexes
   * `quotes_one_accepted_per_job` and `bookings_one_live_per_job` are the
   * database backstop; a violation is surfaced as a controlled conflict.
   */
  async acceptQuote(actor: Principal, id: string, body: AcceptQuoteDto): Promise<QuoteAcceptedDto> {
    try {
      return await withTransaction(this.db, async (trx) => {
        const lockedQuote = await this.repo.lockById(trx, id);
        if (!lockedQuote) throw quoteNotFound();
        const job = await this.repo.lockJob(trx, lockedQuote.jobId);
        if (!job) throw jobNotFound();
        const competing = await this.repo.lockCompetingSubmitted(trx, job.id, lockedQuote.id);

        const { totalMinor, itemCount } = await this.repo.sumLineItems(trx, lockedQuote.id);
        if (itemCount === 0) {
          throw new AppError('INVALID_QUOTE_TOTAL', 'the quote has no line items', 400);
        }
        if (totalMinor !== lockedQuote.totalMinor) {
          throw new AppError('INVALID_QUOTE_TOTAL', 'the stored total does not match the line items', 409);
        }
        if (await this.repo.hasLineItemMismatch(trx, lockedQuote.id)) {
          throw new AppError('INVALID_QUOTE_TOTAL', 'a line item amount is inconsistent', 409);
        }
        if (job.scheduleStart === null || job.scheduleEnd === null) {
          throw new AppError('INVALID_SCHEDULE', 'the job has no schedule to book', 409);
        }

        const bookingId = randomUUID();
        const domainResult = acceptQuoteDomain({
          job: toDomainJob(job),
          quote: toDomainQuote({ ...lockedQuote, totalMinor }),
          competingQuotes: competing.map((other) => toDomainCompetingQuote(other)),
          actor,
          at: unsafeInstant(this.now().toISOString()),
          bookingId: unsafeId(bookingId),
          schedule: {
            start: unsafeInstant(job.scheduleStart.toISOString()),
            end: unsafeInstant(job.scheduleEnd.toISOString()),
          },
          expectedJobVersion: job.version,
          expectedQuoteVersion: body.version,
        });
        if (!domainResult.ok) throw mapDomainError(domainResult.error);

        const accepted = await this.repo.acceptOne(trx, lockedQuote.id, body.version);
        if (!accepted) throw staleQuoteVersion();

        const superseded = await this.repo.supersede(trx, job.id, lockedQuote.id);
        if (superseded !== competing.length) {
          throw new AppError('JOB_ALREADY_BOOKED', 'another quote was decided concurrently', 409);
        }

        const booked = await this.repo.setJobBooked(trx, job.id, job.version);
        if (!booked) throw new AppError('JOB_ALREADY_BOOKED', 'the job is already booked', 409);

        const actorUserId = actor.kind === 'system' ? null : actor.userId;
        const createdBookingId = await this.repo.insertBooking(trx, {
          id: bookingId,
          jobId: job.id,
          quoteId: lockedQuote.id,
          customerId: job.customerId,
          workerId: lockedQuote.workerId,
          currency: job.currency,
          amountMinor: totalMinor,
          scheduledStart: job.scheduleStart.toISOString(),
          scheduledEnd: job.scheduleEnd.toISOString(),
        });
        await this.repo.appendJobHistory(trx, {
          jobId: job.id,
          fromStatus: job.status,
          toStatus: 'booked',
          actorUserId,
          reason: `quote ${lockedQuote.id} accepted`,
        });
        await this.repo.appendBookingHistory(trx, {
          bookingId: createdBookingId,
          actorUserId,
          reason: null,
        });
        await this.audit.record({
          actorUserId,
          actorType: 'user',
          action: 'quotes.accepted',
          targetType: 'quote',
          targetId: lockedQuote.id,
          metadata: {
            jobId: job.id,
            bookingId: createdBookingId,
            totalMinor,
            currency: job.currency,
            superseded: competing.length,
          },
        });

        return {
          quoteId: lockedQuote.id,
          status: 'accepted' as const,
          bookingId: createdBookingId,
          total: { amountMinor: totalMinor, currency: job.currency },
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError('JOB_ALREADY_BOOKED', 'the job already has an accepted quote', 409);
      }
      throw error;
    }
  }

  /** System sweep; returns the number of quotes expired. */
  async expireDueQuotes(actor: Principal, at?: string): Promise<number> {
    if (actor.kind !== 'system') {
      throw new AppError('FORBIDDEN', 'only the system may expire quotes', 403);
    }
    const cutoff = at ?? this.now().toISOString();
    return withTransaction(this.db, async (trx) => {
      const rows = await this.repo.expireDue(trx, cutoff);
      for (const row of rows) {
        await this.audit.record({
          actorUserId: null,
          actorType: 'system',
          action: 'quotes.expired',
          targetType: 'quote',
          targetId: row.id,
          metadata: { jobId: row.jobId, workerId: row.workerId },
        });
      }
      return rows.length;
    });
  }

  async adminListQuotes(actor: Principal, query: AdminQuoteQueryDto): Promise<AdminQuotePageDto> {
    requirePermission(actor, 'jobs:read');
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);
    const rows = await this.repo.listForAdmin({
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.jobId !== undefined ? { jobId: query.jobId } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toAdminQuote),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async adminGetQuote(actor: Principal, id: string): Promise<AdminQuoteDto> {
    requirePermission(actor, 'jobs:read');
    const quote = await this.repo.findById(id);
    if (!quote) throw quoteNotFound();
    return toAdminQuote(quote);
  }

  private async prepareQuote(
    actor: Principal,
    jobId: string,
    body: CreateQuoteDto,
  ): Promise<{
    insert: {
      jobId: string;
      workerId: string;
      currency: string;
      totalMinor: string;
      expiresAt: string;
      lineItems: readonly QuoteLineItemInput[];
    };
  }> {
    if (actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a worker may submit a quote', 403);
    }
    const worker = await this.requireWorkerProfile(actor.userId);
    if (worker.verificationStatus !== 'verified') {
      throw new AppError('WORKER_NOT_VERIFIED', 'only a verified worker may quote', 403);
    }
    const job = await this.repo.findJob(jobId);
    if (!job) throw jobNotFound();
    if (!ACCEPTING_JOB_STATUSES.includes(job.status)) {
      throw new AppError('JOB_NOT_ACCEPTING_QUOTES', 'the job is not accepting quotes', 409);
    }
    const opportunity = await this.repo.findAcceptedOpportunity(job.id, worker.workerId);
    if (!opportunity) {
      throw new AppError(
        'OPPORTUNITY_NOT_ACCEPTED',
        'accept the job opportunity before submitting a quote',
        403,
      );
    }

    const validUntil = new Date(body.validUntil);
    if (Number.isNaN(validUntil.getTime())) {
      throw new AppError('INVALID_INSTANT', 'quote expiry is not a valid instant', 400);
    }
    const now = this.now();
    if (validUntil.getTime() <= now.getTime()) {
      throw new AppError('INVALID_INSTANT', 'quote expiry must be in the future', 400);
    }
    if (job.scheduleStart !== null && validUntil.getTime() > job.scheduleStart.getTime()) {
      throw new AppError(
        'INVALID_INSTANT',
        'quote expiry must not be later than the scheduled start',
        400,
      );
    }

    const lineItems: QuoteLineItemInput[] = [];
    let total = 0n;
    for (const item of body.lineItems) {
      if (!UNIT_AMOUNT_PATTERN.test(item.unitAmountMinor)) {
        throw new AppError('INVALID_QUOTE_TOTAL', 'unit amount must be a minor-unit integer', 400);
      }
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
        throw new AppError('INVALID_QUOTE_TOTAL', 'line item quantity must be positive', 400);
      }
      const amount = BigInt(item.unitAmountMinor) * BigInt(item.quantity);
      total += amount;
      if (total > MAX_QUOTE_MINOR) {
        throw new AppError('INVALID_QUOTE_TOTAL', 'quote total exceeds the supported range', 400);
      }
      lineItems.push({
        description: item.description,
        quantity: item.quantity,
        unitAmountMinor: item.unitAmountMinor,
        amountMinor: amount.toString(),
      });
    }
    if (total <= 0n) {
      throw new AppError('INVALID_QUOTE_TOTAL', 'a quote must have a positive total', 400);
    }

    return {
      insert: {
        jobId: job.id,
        workerId: worker.workerId,
        currency: job.currency,
        totalMinor: total.toString(),
        expiresAt: validUntil.toISOString(),
        lineItems,
      },
    };
  }

  private async listWithFilter(
    query: QuoteQueryDto,
    run: (filter: QuoteListFilter) => Promise<readonly QuoteRecord[]>,
  ): Promise<QuotePageDto> {
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);
    const rows = await run({
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toQuote),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  private async requireWorkerProfile(
    userId: string,
  ): Promise<{ workerId: string; verificationStatus: string }> {
    const worker = await this.repo.findWorkerProfile(userId);
    if (!worker) {
      throw new AppError('WORKER_PROFILE_REQUIRED', 'a worker profile is required', 403);
    }
    return worker;
  }
}

function requirePermission(actor: Principal, permission: Parameters<typeof hasPermission>[1]): void {
  if (!hasPermission(actor, permission)) {
    throw new AppError('FORBIDDEN', `missing permission: ${permission}`, 403);
  }
}

function jobNotFound(): AppError {
  return new AppError('JOB_NOT_FOUND', 'job not found', 404);
}

function quoteNotFound(): AppError {
  return new AppError('QUOTE_NOT_FOUND', 'quote not found', 404);
}

function quoteAlreadySubmitted(): AppError {
  return new AppError('QUOTE_ALREADY_SUBMITTED', 'a submitted quote cannot be edited', 409);
}

function staleQuoteVersion(): AppError {
  return new AppError('STALE_VERSION', 'quote version is stale', 409);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

/**
 * Maps a domain failure to the HTTP contract. 409 for state/concurrency,
 * 403 for actor authorization, 400 for invalid input.
 */
function mapDomainError(error: DomainError): AppError {
  const status =
    error.code === 'FORBIDDEN_ACTOR' || error.code === 'NOT_A_PARTICIPANT'
      ? 403
      : error.code === 'INVALID_SCHEDULE' ||
          error.code === 'INVALID_MONEY' ||
          error.code === 'INVALID_CURRENCY' ||
          error.code === 'INVALID_INSTANT' ||
          error.code === 'INVALID_ID'
        ? 400
        : 409;
  return new AppError(error.code, error.message, status);
}

/**
 * The domain aggregate identifies the worker by user id (that is what the
 * actor carries), while the database stores the worker-profile id.
 */
function toDomainQuote(
  quote: {
    readonly id: string;
    readonly jobId: string;
    readonly workerUserId: string;
    readonly status: string;
    readonly version: number;
    readonly totalMinor: string;
    readonly currency: string;
    readonly expiresAt: Date;
  },
): Quote {
  return {
    id: unsafeId(quote.id),
    jobId: unsafeId(quote.jobId),
    workerId: unsafeId(quote.workerUserId),
    state: quote.status as QuoteState,
    version: quote.version,
    amount: { amountMinor: quote.totalMinor, currency: quote.currency },
    expiresAt: unsafeInstant(quote.expiresAt.toISOString()),
  };
}

function toDomainCompetingQuote(quote: {
  readonly id: string;
  readonly jobId: string;
  readonly workerId: string;
  readonly version: number;
  readonly totalMinor: string;
  readonly currency: string;
  readonly expiresAt: Date;
}): Quote {
  return {
    id: unsafeId(quote.id),
    jobId: unsafeId(quote.jobId),
    workerId: unsafeId(quote.workerId),
    state: 'submitted',
    version: quote.version,
    amount: { amountMinor: quote.totalMinor, currency: quote.currency },
    expiresAt: unsafeInstant(quote.expiresAt.toISOString()),
  };
}

function toDomainJob(job: QuoteJobRecord): Job {
  return {
    id: unsafeId(job.id),
    customerId: unsafeId(job.customerId),
    state: job.status as Job['state'],
    version: job.version,
    currency: job.currency,
  };
}

function toQuote(quote: QuoteRecord): QuoteDto {
  return {
    id: quote.id,
    jobId: quote.jobId,
    workerId: quote.workerId,
    status: quote.status as QuoteDto['status'],
    total: { amountMinor: quote.totalMinor, currency: quote.currency },
    lineItems: quote.lineItems.map((item) => ({
      id: item.id,
      description: item.description,
      quantity: item.quantity,
      unitPrice: { amountMinor: item.unitAmountMinor, currency: quote.currency },
      amount: { amountMinor: item.amountMinor, currency: quote.currency },
    })),
    message: null,
    validUntil: quote.expiresAt.toISOString(),
    submittedAt: quote.submittedAt ? quote.submittedAt.toISOString() : null,
    decidedAt: null,
    createdAt: quote.createdAt.toISOString(),
    updatedAt: quote.updatedAt.toISOString(),
    version: quote.version,
  };
}

function toAdminQuote(quote: QuoteRecord): AdminQuoteDto {
  return {
    id: quote.id,
    jobId: quote.jobId,
    workerId: quote.workerId,
    status: quote.status as AdminQuoteDto['status'],
    total: { amountMinor: quote.totalMinor, currency: quote.currency },
    submittedAt: quote.submittedAt ? quote.submittedAt.toISOString() : null,
    createdAt: quote.createdAt.toISOString(),
    version: quote.version,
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
