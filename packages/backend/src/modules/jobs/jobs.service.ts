import { Inject, Injectable } from '@nestjs/common';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js, so the bare specifier cannot resolve at
// runtime yet. Fixing that needs the ROOT lease; see the PR blockers.
import {
  canTransitionJob,
  hasPermission,
  isJobState,
  isTerminalJobState,
  type Principal,
} from '@hs/domain/src/index.js';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import { JobsRepository, type JobRecord } from './jobs.repository.js';
import type {
  AdminJobDto,
  AdminJobPageDto,
  AdminJobQueryDto,
  CancelJobDto,
  CreateJobDto,
  JobDto,
  JobPageDto,
  JobQueryDto,
  JobScheduleDto,
  JobSummaryDto,
  UpdateJobDto,
} from './dto/jobs.dto.js';

const DEFAULT_LIMIT = 20;
const DEFAULT_CURRENCY = 'GBP';
/** Statuses in which the owner may still edit the request. */
const EDITABLE_STATUSES: readonly string[] = ['draft', 'open', 'matching'];

/**
 * Contract/schema gaps this service works around (reported in the PR):
 *
 * 1. `jobs` (migration 0005) has no `title` column and one `address_line`
 *    text column. The contract's title and structured address parts are
 *    stored reversibly inside those two columns (title + blank line +
 *    description; address parts separated by newlines) so no input is lost
 *    until a DB-leased migration adds real columns.
 * 2. Schedule flexibility (`fixed`/`flexible`) has no column; it is reported
 *    as `fixed`, which is the only behaviour matching a stored start/end.
 * 3. There is no stored idempotency record in this schema (migration 0018 is
 *    a later round), so duplicate-submit protection is not implemented here.
 */
@Injectable()
export class JobsService {
  constructor(
    private readonly repo: JobsRepository,
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  async createJob(actor: Principal, body: CreateJobDto): Promise<JobDto> {
    if (actor.kind !== 'customer') {
      throw new AppError('FORBIDDEN', 'only a customer may create a job request', 403);
    }
    const service = await this.catalog.findActiveServiceForRequest(body.serviceId);
    if (!service) throw new AppError('SERVICE_NOT_FOUND', 'catalog service not found', 404);

    const requirements = body.requirements ?? {};
    const violations = this.catalog.validateRequirements(service.requirementSchema, requirements);
    if (violations.length > 0) {
      throw new AppError(
        'INVALID_REQUIREMENTS',
        `job requirements do not match the catalog schema: ${violations
          .map((violation) => `${violation.field}=${violation.reason}`)
          .join(', ')}`,
        400,
      );
    }
    assertSchedule(body.schedule);

    const id = await withTransaction(this.db, async (trx) => {
      const createdId = await this.repo.insert(trx, {
        customerId: actor.userId,
        serviceId: body.serviceId,
        description: encodeContent(body.title, body.description),
        requirements,
        addressLine: encodeAddress(body.location),
        latitude: body.location.latitude,
        longitude: body.location.longitude,
        scheduleStart: body.schedule.startAt,
        scheduleEnd: body.schedule.endAt ?? null,
        currency: body.budget?.currency ?? DEFAULT_CURRENCY,
        budgetMinor: body.budget?.amountMinor ?? null,
      });
      await this.repo.appendHistory(trx, {
        jobId: createdId,
        fromStatus: null,
        toStatus: 'open',
        actorUserId: actor.userId,
        reason: null,
      });
      return createdId;
    });

    return this.getJob(actor, id);
  }

  async listMyJobs(actor: Principal, query: JobQueryDto): Promise<JobPageDto> {
    if (actor.kind !== 'customer' && actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a customer or worker may list own jobs', 403);
    }
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const rows = await this.repo.listForParticipant(actor.userId, {
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.serviceId !== undefined ? { serviceId: query.serviceId } : {}),
      ...(query.scheduledAfter !== undefined ? { scheduledAfter: query.scheduledAfter } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toSummary),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async getJob(actor: Principal, id: string): Promise<JobDto> {
    const job = await this.repo.findById(id);
    if (!job) throw jobNotFound();
    assertParticipant(actor, job);
    return toJob(job);
  }

  async updateJob(actor: Principal, id: string, body: UpdateJobDto): Promise<JobDto> {
    const existing = await this.repo.findById(id);
    if (!existing) throw jobNotFound();
    if (actor.kind !== 'customer' || actor.userId !== existing.customerId) {
      throw new AppError('FORBIDDEN', 'only the owning customer may edit a job', 403);
    }
    if (!EDITABLE_STATUSES.includes(existing.status)) {
      throw new AppError('JOB_NOT_EDITABLE', 'the job can no longer be edited', 409);
    }
    if (existing.version !== body.version) throw staleVersion();

    const content = decodeContent(existing.description);
    const requirements = body.requirements;
    if (requirements !== undefined) {
      const service = await this.catalog.findActiveServiceForRequest(existing.serviceId);
      if (!service) throw new AppError('SERVICE_NOT_FOUND', 'catalog service not found', 404);
      const violations = this.catalog.validateRequirements(service.requirementSchema, requirements);
      if (violations.length > 0) {
        throw new AppError('INVALID_REQUIREMENTS', 'job requirements do not match the catalog schema', 400);
      }
    }
    if (body.schedule) assertSchedule(body.schedule);

    await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockById(trx, id);
      if (!locked) throw jobNotFound();
      if (locked.customerId !== actor.userId) {
        throw new AppError('FORBIDDEN', 'only the owning customer may edit a job', 403);
      }
      if (!EDITABLE_STATUSES.includes(locked.status)) {
        throw new AppError('JOB_NOT_EDITABLE', 'the job can no longer be edited', 409);
      }
      if (locked.version !== body.version) throw staleVersion();

      const changes = {
        ...(body.description !== undefined
          ? { description: encodeContent(content.title, body.description) }
          : {}),
        ...(requirements !== undefined ? { requirements } : {}),
        ...(body.schedule
          ? { scheduleStart: body.schedule.startAt, scheduleEnd: body.schedule.endAt ?? null }
          : {}),
      };
      const ok = await this.repo.update(trx, id, body.version, changes);
      if (!ok) throw staleVersion();
    });

    return this.getJob(actor, id);
  }

  async cancelJob(actor: Principal, id: string, body: CancelJobDto): Promise<JobDto> {
    const existing = await this.repo.findById(id);
    if (!existing) throw jobNotFound();
    const isOwner = actor.kind !== 'system' && actor.userId === existing.customerId;
    const isAdmin = hasPermission(actor, 'jobs:manage');
    if (!isOwner && !isAdmin) {
      throw new AppError('FORBIDDEN', 'only the owning customer or an operator may cancel a job', 403);
    }
    if (existing.version !== body.version) throw staleVersion();
    if (!isJobState(existing.status)) {
      throw new AppError('INVALID_STATE', 'job has an unknown status', 409);
    }
    if (isTerminalJobState(existing.status) || !canTransitionJob(existing.status, 'cancelled')) {
      throw new AppError('INVALID_STATE', 'job cannot be cancelled from its current status', 409);
    }

    await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockById(trx, id);
      if (!locked) throw jobNotFound();
      if (locked.version !== body.version) throw staleVersion();
      if (!isJobState(locked.status) || !canTransitionJob(locked.status, 'cancelled')) {
        throw new AppError('INVALID_STATE', 'job cannot be cancelled from its current status', 409);
      }
      const ok = await this.repo.setStatus(trx, id, body.version, 'cancelled');
      if (!ok) throw staleVersion();
      await this.repo.appendHistory(trx, {
        jobId: id,
        fromStatus: locked.status,
        toStatus: 'cancelled',
        actorUserId: actor.kind === 'system' ? null : actor.userId,
        reason: body.reason,
      });
      await this.audit.record({
        actorUserId: actor.kind === 'system' ? null : actor.userId,
        actorType: isAdmin ? 'admin' : 'user',
        action: 'jobs.cancelled',
        targetType: 'job',
        targetId: id,
        metadata: { reason: body.reason, previousStatus: locked.status },
      });
    });

    return this.getJob(actor, id);
  }

  async adminListJobs(actor: Principal, query: AdminJobQueryDto): Promise<AdminJobPageDto> {
    requirePermission(actor, 'jobs:read');
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const rows = await this.repo.listForAdmin({
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.customerId !== undefined ? { customerId: query.customerId } : {}),
      ...(query.query !== undefined ? { query: query.query } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toAdminJob),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async adminGetJob(actor: Principal, id: string): Promise<AdminJobDto> {
    requirePermission(actor, 'jobs:read');
    const job = await this.repo.findById(id);
    if (!job) throw jobNotFound();
    return toAdminJob(job);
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

function staleVersion(): AppError {
  return new AppError('STALE_VERSION', 'job version is stale', 409);
}

/** Owner, an operator with `jobs:read`, or the worker holding a live booking. */
function assertParticipant(actor: Principal, job: JobRecord): void {
  const isOwner = actor.kind !== 'system' && actor.userId === job.customerId;
  const isAssignedWorker =
    actor.kind === 'worker' && job.bookedWorkerUserId === actor.userId;
  const isAdmin = hasPermission(actor, 'jobs:read') || hasPermission(actor, 'jobs:manage');
  if (!isOwner && !isAssignedWorker && !isAdmin) {
    // Precise coordinates are never serialized for an unauthorized caller.
    throw new AppError('FORBIDDEN', 'not a participant of this job', 403);
  }
}

function assertSchedule(schedule: JobScheduleDto): void {
  const start = new Date(schedule.startAt);
  if (Number.isNaN(start.getTime())) {
    throw new AppError('INVALID_SCHEDULE', 'schedule start is not a valid instant', 400);
  }
  if (schedule.endAt === null || schedule.endAt === undefined) return;
  const end = new Date(schedule.endAt);
  if (Number.isNaN(end.getTime()) || end.getTime() < start.getTime()) {
    throw new AppError('INVALID_SCHEDULE', 'schedule must end at or after it starts', 400);
  }
}

/** `jobs.description` holds `title` + blank line + description. */
function encodeContent(title: string, description: string): string {
  const safeTitle = title.replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${safeTitle}\n\n${description}`;
}

function decodeContent(stored: string): { title: string; description: string } {
  const separator = stored.indexOf('\n\n');
  if (separator >= 0) {
    return { title: stored.slice(0, separator), description: stored.slice(separator + 2) };
  }
  const firstLine = stored.split('\n', 1)[0] ?? stored;
  return { title: firstLine.slice(0, 120), description: stored };
}

/** `jobs.address_line` holds the structured parts separated by newlines. */
function encodeAddress(location: {
  addressLine1: string;
  addressLine2?: string;
  city: string;
  postcode: string;
}): string {
  return [location.addressLine1, location.addressLine2 ?? '', location.city, location.postcode]
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .join('\n');
}

function decodeAddress(stored: string): {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postcode: string | null;
} {
  const [line1 = '', line2 = '', city = '', postcode = ''] = stored.split('\n');
  const clean = (value: string): string | null => (value.trim() === '' ? null : value);
  return {
    addressLine1: clean(line1),
    addressLine2: clean(line2),
    city: clean(city),
    postcode: clean(postcode),
  };
}

function toSchedule(job: JobRecord): JobScheduleDto {
  return {
    startAt: (job.scheduleStart ?? job.createdAt).toISOString(),
    endAt: job.scheduleEnd ? job.scheduleEnd.toISOString() : null,
    flexibility: 'fixed',
  };
}

function toSummary(job: JobRecord): JobSummaryDto {
  const content = decodeContent(job.description);
  const address = decodeAddress(job.addressLine);
  return {
    id: job.id,
    customerId: job.customerId,
    serviceId: job.serviceId,
    status: job.status as JobSummaryDto['status'],
    title: content.title,
    schedule: toSchedule(job),
    location: {
      latitude: job.latitude,
      longitude: job.longitude,
      addressLine1: address.addressLine1,
      addressLine2: address.addressLine2,
      city: address.city,
      postcode: address.postcode,
      exact: true,
      radiusMeters: 0,
    },
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    version: job.version,
  };
}

function toJob(job: JobRecord): JobDto {
  const content = decodeContent(job.description);
  return {
    ...toSummary(job),
    description: content.description,
    requirements: toRequirements(job.requirements),
    budget:
      job.budgetMinor === null
        ? null
        : { amountMinor: String(job.budgetMinor), currency: job.currency },
    quoteCount: job.quoteCount,
    acceptedQuoteId: job.acceptedQuoteId,
  };
}

/** Operators see a rounded area only; the exact point never leaves the API. */
function toAdminJob(job: JobRecord): AdminJobDto {
  const content = decodeContent(job.description);
  return {
    id: job.id,
    customerId: job.customerId,
    status: job.status as AdminJobDto['status'],
    title: content.title,
    schedule: toSchedule(job),
    area: {
      latitude: Math.round(job.latitude * 100) / 100,
      longitude: Math.round(job.longitude * 100) / 100,
    },
    createdAt: job.createdAt.toISOString(),
    version: job.version,
  };
}

function toRequirements(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null || entry === undefined) continue;
    out[key] = typeof entry === 'string' ? entry : JSON.stringify(entry);
  }
  return out;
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
