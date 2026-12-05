import { Inject, Injectable } from '@nestjs/common';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js, so the bare specifier cannot resolve at
// runtime yet. Fixing that needs the ROOT lease; see the PR blockers.
import { hasPermission, type Principal } from '@hs/domain/src/index.js';
import type { Kysely } from 'kysely';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import type { DB } from '../../database/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';
import {
  WorkersRepository,
  type AvailabilityWindowRecord,
  type WorkerRecord,
} from './workers.repository.js';
import type {
  AdminWorkerDto,
  AdminWorkerPageDto,
  AdminWorkerQueryDto,
  AvailabilityDto,
  AvailabilityInputDto,
  ServiceAreaInputDto,
  WorkerProfileDto,
  WorkerProfileInputDto,
  WorkerVerificationInputDto,
} from './dto/workers.dto.js';

const LIST_LIMIT = 100;
/** `worker_availability` stores windows only; there is no timezone column. */
const AVAILABILITY_TIMEZONE = 'UTC';

const VERIFICATION_DECISIONS = {
  verify: { to: 'verified', from: ['unsubmitted', 'pending', 'rejected'] },
  reject: { to: 'rejected', from: ['unsubmitted', 'pending'] },
  suspend: { to: 'suspended', from: ['verified'] },
} as const;

@Injectable()
export class WorkersService {
  constructor(
    private readonly repo: WorkersRepository,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  async getMyWorkerProfile(actor: Principal): Promise<WorkerProfileDto> {
    const profile = await this.requireOwnProfile(actor);
    return toProfile(profile);
  }

  async replaceMyWorkerProfile(
    actor: Principal,
    body: WorkerProfileInputDto,
  ): Promise<WorkerProfileDto> {
    await this.requireOwnProfile(actor);
    const skillIds = [...new Set(body.skillIds)];

    const updated = await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockByUserId(trx, actorUserId(actor));
      if (!locked) throw profileNotFound();
      if (locked.version !== body.version) throw staleVersion();

      const ok = await this.repo.updateProfile(trx, locked.id, body.version, {
        displayName: body.displayName,
        bio: body.bio ?? null,
      });
      if (!ok) throw staleVersion();
      await this.repo.replaceSkills(trx, locked.id, skillIds);
      return locked.id;
    });

    const result = await this.repo.findById(updated);
    if (!result) throw profileNotFound();
    return toProfile(result);
  }

  async replaceMyServiceArea(actor: Principal, body: ServiceAreaInputDto): Promise<WorkerProfileDto> {
    await this.requireOwnProfile(actor);

    const updatedId = await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockByUserId(trx, actorUserId(actor));
      if (!locked) throw profileNotFound();
      if (locked.version !== body.version) throw staleVersion();

      const bumped = await this.repo.bumpVersion(trx, locked.id, body.version);
      if (!bumped) throw staleVersion();
      await this.repo.replaceServiceArea(trx, locked.id, {
        latitude: body.serviceArea.latitude,
        longitude: body.serviceArea.longitude,
        radiusMeters: body.serviceArea.radiusMeters,
      });
      return locked.id;
    });

    const result = await this.repo.findById(updatedId);
    if (!result) throw profileNotFound();
    return toProfile(result);
  }

  async getMyAvailability(actor: Principal): Promise<AvailabilityDto> {
    const profile = await this.requireOwnProfile(actor);
    return toAvailability(profile);
  }

  async replaceMyAvailability(
    actor: Principal,
    body: AvailabilityInputDto,
  ): Promise<AvailabilityDto> {
    if (body.timezone !== AVAILABILITY_TIMEZONE) {
      throw new AppError(
        'CONTRACT_STORAGE_GAP',
        'worker_availability has no timezone column; only UTC windows can be stored',
        501,
      );
    }
    const windows = normalizeWindows(body.windows);
    await this.requireOwnProfile(actor);

    const updatedId = await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockByUserId(trx, actorUserId(actor));
      if (!locked) throw profileNotFound();
      if (locked.version !== body.version) throw staleVersion();

      const bumped = await this.repo.bumpVersion(trx, locked.id, body.version);
      if (!bumped) throw staleVersion();
      await this.repo.replaceAvailability(trx, locked.id, windows);
      return locked.id;
    });

    const result = await this.repo.findById(updatedId);
    if (!result) throw profileNotFound();
    return toAvailability(result);
  }

  async adminListWorkers(actor: Principal, query: AdminWorkerQueryDto): Promise<AdminWorkerPageDto> {
    requirePermission(actor, 'workers:read');
    const rows = await this.repo.list({
      ...(query.verificationStatus !== undefined
        ? { verificationStatus: query.verificationStatus }
        : {}),
      ...(query.query !== undefined ? { query: query.query } : {}),
      limit: LIST_LIMIT,
    });
    return { items: rows.map(toAdminWorker), nextCursor: null };
  }

  async adminGetWorker(actor: Principal, id: string): Promise<AdminWorkerDto> {
    requirePermission(actor, 'workers:read');
    const worker = await this.repo.findById(id);
    if (!worker) throw profileNotFound();
    return toAdminWorker(worker);
  }

  async adminDecideWorkerVerification(
    actor: Principal,
    id: string,
    body: WorkerVerificationInputDto,
  ): Promise<AdminWorkerDto> {
    requirePermission(actor, 'workers:verify');
    const worker = await this.repo.findById(id);
    if (!worker) throw profileNotFound();

    const rule = VERIFICATION_DECISIONS[body.decision];
    if (!(rule.from as readonly string[]).includes(worker.verificationStatus)) {
      throw new AppError(
        'INVALID_STATE',
        `cannot ${body.decision} a worker whose status is ${worker.verificationStatus}`,
        409,
      );
    }
    if (worker.version !== body.version) throw staleVersion();

    const updatedId = await withTransaction(this.db, async (trx) => {
      const changed = await this.repo.updateVerificationStatus(trx, id, body.version, rule.to);
      if (!changed) throw staleVersion();
      await this.audit.record({
        actorUserId: actorUserId(actor),
        actorType: 'admin',
        action: `admin.workers.${body.decision}`,
        targetType: 'worker_profile',
        targetId: id,
        metadata: { reason: body.reason, from: worker.verificationStatus, to: rule.to },
      });
      return id;
    });

    const result = await this.repo.findById(updatedId);
    if (!result) throw profileNotFound();
    return toAdminWorker(result);
  }

  private async requireOwnProfile(actor: Principal): Promise<WorkerRecord> {
    if (actor.kind !== 'worker') {
      throw new AppError('FORBIDDEN', 'only a worker may use worker self-service', 403);
    }
    const profile = await this.repo.findByUserId(actor.userId);
    if (!profile) throw profileNotFound();
    return profile;
  }
}

function actorUserId(actor: Principal): string {
  if (actor.kind === 'system') throw new AppError('FORBIDDEN', 'system principal has no account', 403);
  return actor.userId;
}

function requirePermission(actor: Principal, permission: Parameters<typeof hasPermission>[1]): void {
  if (!hasPermission(actor, permission)) {
    throw new AppError('FORBIDDEN', `missing permission: ${permission}`, 403);
  }
}

function profileNotFound(): AppError {
  return new AppError('WORKER_PROFILE_NOT_FOUND', 'worker profile not found', 404);
}

function staleVersion(): AppError {
  return new AppError('STALE_VERSION', 'worker profile version is stale', 409);
}

/** Rejects overlapping or inverted windows before touching the database. */
function normalizeWindows(
  windows: readonly AvailabilityWindowRecord[],
): readonly AvailabilityWindowRecord[] {
  const sorted = [...windows].sort(
    (left, right) => left.dayOfWeek - right.dayOfWeek || left.startMinute - right.startMinute,
  );
  const seen = new Set<string>();
  let previous: AvailabilityWindowRecord | null = null;
  for (const window of sorted) {
    if (window.endMinute <= window.startMinute) {
      throw new AppError('INVALID_SCHEDULE', 'availability window must end after it starts', 400);
    }
    const key = `${window.dayOfWeek}:${window.startMinute}`;
    if (seen.has(key)) {
      throw new AppError('INVALID_SCHEDULE', 'duplicate availability window', 400);
    }
    seen.add(key);
    if (
      previous &&
      previous.dayOfWeek === window.dayOfWeek &&
      window.startMinute < previous.endMinute
    ) {
      throw new AppError('INVALID_SCHEDULE', 'availability windows must not overlap', 400);
    }
    previous = window;
  }
  return sorted;
}

function toProfile(worker: WorkerRecord): WorkerProfileDto {
  return {
    id: worker.id,
    userId: worker.userId,
    displayName: worker.displayName ?? '',
    bio: worker.bio,
    skillIds: [...worker.skillIds],
    verificationStatus: worker.verificationStatus as WorkerProfileDto['verificationStatus'],
    ratingAverage: worker.rating,
    ratingCount: worker.ratingCount,
    serviceArea: worker.serviceArea,
    updatedAt: worker.updatedAt.toISOString(),
    version: worker.version,
  };
}

function toAvailability(worker: WorkerRecord): AvailabilityDto {
  return {
    timezone: AVAILABILITY_TIMEZONE,
    windows: worker.availability.map((window) => ({ ...window })),
    updatedAt: worker.updatedAt.toISOString(),
    version: worker.version,
  };
}

function toAdminWorker(worker: WorkerRecord): AdminWorkerDto {
  return {
    id: worker.id,
    userId: worker.userId,
    displayName: worker.displayName ?? '',
    verificationStatus: worker.verificationStatus as AdminWorkerDto['verificationStatus'],
    ratingCount: worker.ratingCount,
    createdAt: worker.createdAt.toISOString(),
    version: worker.version,
  };
}
