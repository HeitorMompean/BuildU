import { Injectable } from '@nestjs/common';
// Temporary deep import: `@hs/domain`'s package entry points at dist/index.js
// while tsc emits dist/src/index.js, so the bare specifier cannot resolve at
// runtime yet. Fixing that needs the ROOT lease; see the PR blockers.
import { hasPermission, type Principal } from '@hs/domain/src/index.js';

import { AppError } from '../../common/errors/app-error.js';
import { withTransaction } from '../../database/transaction.js';
import { AuditService } from '../audit/audit.service.js';
import type { DB } from '../../database/types.js';
import type { Kysely } from 'kysely';
import { Inject } from '@nestjs/common';
import {
  DATABASE_CONNECTION,
  IdentityRepository,
  USER_VERSION,
  type UserRecord,
} from './identity.repository.js';
import type {
  AdminUserDto,
  AdminUserPageDto,
  AdminUserQueryDto,
  AuditEntryDto,
  AuditPageDto,
  AuditQueryDto,
  ConsentDto,
  ConsentRequestDto,
  DeletionAcceptedDto,
  MeDto,
  UpdateAdminUserDto,
  UpdateMeDto,
} from './dto/identity.dto.js';

/**
 * Contract/schema gaps this service works around, reported in the PR:
 *
 * 1. `users` (migration 0002) has no `version`, `locale`, `timezone` or
 *    deletion-scheduling column. `locale`/`timezone` are reported as the
 *    documented defaults and only accepted back unchanged; a different value
 *    is rejected instead of silently dropped. Account deletion is not
 *    implemented (501) because scheduling needs a column the schema lacks.
 * 2. The database status set is `active|suspended|deleted`; the contract set
 *    is `active|suspended|deletion_requested`. Only the first two are writable.
 */
const DEFAULT_LOCALE = 'en-GB';
const DEFAULT_TIMEZONE = 'Europe/London';
const LIST_LIMIT = 100;

@Injectable()
export class IdentityService {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly audit: AuditService,
    @Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>,
  ) {}

  async getMe(actor: Principal): Promise<MeDto> {
    const userId = requireAccount(actor);
    const user = await this.repo.findById(userId);
    if (!user) throw new AppError('ACCOUNT_NOT_FOUND', 'account not found', 404);
    return toMe(user);
  }

  async updateMe(actor: Principal, body: UpdateMeDto): Promise<MeDto> {
    const userId = requireAccount(actor);
    if (body.locale !== undefined && body.locale !== DEFAULT_LOCALE) {
      throw storageGap('users.locale', 'locale preference needs a database column');
    }
    if (body.timezone !== undefined && body.timezone !== DEFAULT_TIMEZONE) {
      throw storageGap('users.timezone', 'timezone preference needs a database column');
    }
    if (body.version !== USER_VERSION) {
      throw new AppError('STALE_VERSION', 'account version is stale', 409);
    }

    const updated = await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockById(trx, userId);
      if (!locked) throw new AppError('ACCOUNT_NOT_FOUND', 'account not found', 404);
      return this.repo.updateProfile(trx, userId, {
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
      });
    });
    return toMe(updated);
  }

  async recordMyConsent(actor: Principal, body: ConsentRequestDto): Promise<ConsentDto> {
    const userId = requireAccount(actor);
    const consent = await withTransaction(this.db, (trx) =>
      this.repo.upsertConsent(trx, userId, body.type, body.documentVersion, body.accepted),
    );
    return {
      id: consent.id,
      type: consent.kind as ConsentDto['type'],
      documentVersion: consent.version,
      accepted: consent.revokedAt === null,
      recordedAt: (consent.revokedAt ?? consent.grantedAt).toISOString(),
    };
  }

  async requestMyDeletion(actor: Principal): Promise<DeletionAcceptedDto> {
    requireAccount(actor);
    // `users` has no deletion-scheduling column and its status check does not
    // allow `deletion_requested`, so an honest schedule cannot be persisted.
    throw storageGap('users.deletion_requested_at', 'account deletion scheduling needs a migration');
  }

  async adminListUsers(actor: Principal, query: AdminUserQueryDto): Promise<AdminUserPageDto> {
    requirePermission(actor, 'users:read');
    const users = await this.repo.list({
      ...(query.status !== undefined ? { status: toDbStatus(query.status) } : {}),
      ...(query.query !== undefined ? { query: query.query } : {}),
      limit: LIST_LIMIT,
    });
    return { items: users.map(toAdminUser), nextCursor: null };
  }

  async adminGetUser(actor: Principal, id: string): Promise<AdminUserDto> {
    requirePermission(actor, 'users:read');
    const user = await this.repo.findById(id);
    if (!user) throw new AppError('ACCOUNT_NOT_FOUND', 'account not found', 404);
    return toAdminUser(user);
  }

  async adminUpdateUserStatus(actor: Principal, id: string, body: UpdateAdminUserDto): Promise<AdminUserDto> {
    requirePermission(actor, 'users:manage');
    if (body.status === 'deletion_requested') {
      throw storageGap('users.status', 'deletion_requested is not a writable database status');
    }
    if (body.version !== USER_VERSION) {
      throw new AppError('STALE_VERSION', 'account version is stale', 409);
    }

    const updated = await withTransaction(this.db, async (trx) => {
      const locked = await this.repo.lockById(trx, id);
      if (!locked) throw new AppError('ACCOUNT_NOT_FOUND', 'account not found', 404);
      const next = await this.repo.updateStatus(trx, id, body.status);
      await this.audit.record({
        actorUserId: actorUserId(actor),
        actorType: 'admin',
        action: 'admin.users.status_changed',
        targetType: 'user',
        targetId: id,
        metadata: { from: locked.status, to: body.status, reason: body.reason },
      });
      return next;
    });
    return toAdminUser(updated);
  }

  async adminListAudit(actor: Principal, query: AuditQueryDto): Promise<AuditPageDto> {
    requirePermission(actor, 'audit:read');
    const rows = await this.repo.listAudit({
      ...(query.actorId !== undefined ? { actorId: query.actorId } : {}),
      ...(query.action !== undefined ? { action: query.action } : {}),
      ...(query.from !== undefined ? { from: query.from } : {}),
      ...(query.to !== undefined ? { to: query.to } : {}),
      limit: LIST_LIMIT,
    });
    return { items: rows.map(toAuditEntry), nextCursor: null };
  }
}

function actorUserId(actor: Principal): string {
  if (actor.kind === 'system') {
    throw new AppError('FORBIDDEN', 'a system principal has no account', 403);
  }
  return actor.userId;
}

function requireAccount(actor: Principal): string {
  if (actor.kind === 'system') {
    throw new AppError('FORBIDDEN', 'a system principal cannot act as an account', 403);
  }
  return actor.userId;
}

function requirePermission(actor: Principal, permission: Parameters<typeof hasPermission>[1]): void {
  if (!hasPermission(actor, permission)) {
    throw new AppError('FORBIDDEN', `missing permission: ${permission}`, 403);
  }
}

function storageGap(field: string, message: string): AppError {
  return new AppError('CONTRACT_STORAGE_GAP', `${field}: ${message}`, 501);
}

function toDbStatus(status: AdminUserDto['status']): string {
  return status;
}

function statusFromDb(status: string): AdminUserDto['status'] {
  if (status === 'active' || status === 'suspended') return status;
  // `deleted` has no contract equivalent; surface it as a pending deletion so
  // operators can see the account rather than losing it from the directory.
  return 'deletion_requested';
}

function toMe(user: UserRecord): MeDto {
  return {
    id: user.id,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    phone: user.phone,
    locale: DEFAULT_LOCALE,
    timezone: DEFAULT_TIMEZONE,
    status: statusFromDb(user.status),
    roles: [...user.roles],
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    version: USER_VERSION,
  };
}

function toAdminUser(user: UserRecord): AdminUserDto {
  return {
    id: user.id,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    status: statusFromDb(user.status),
    roles: [...user.roles],
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    version: USER_VERSION,
  };
}

function toAuditEntry(row: {
  id: string;
  actorUserId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
  requestId: string | null;
  createdAt: Date;
}): AuditEntryDto {
  return {
    id: row.id,
    actorId: row.actorUserId,
    action: row.action,
    targetType: row.targetType ?? '',
    targetId: row.targetId ?? '',
    metadata: stringifyMetadata(row.metadata),
    requestId: row.requestId,
    occurredAt: row.createdAt.toISOString(),
  };
}

/** Audit metadata is stored as JSONB; the contract exposes flat strings only. */
function stringifyMetadata(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null || entry === undefined) continue;
    out[key] = typeof entry === 'string' ? entry : JSON.stringify(entry);
  }
  return out;
}
