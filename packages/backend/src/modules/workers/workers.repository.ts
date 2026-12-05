import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface ServiceAreaRecord {
  readonly latitude: number;
  readonly longitude: number;
  readonly radiusMeters: number;
}

export interface WorkerRecord {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string | null;
  readonly bio: string | null;
  readonly verificationStatus: string;
  readonly rating: string | null;
  readonly ratingCount: number;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly skillIds: readonly string[];
  readonly serviceArea: ServiceAreaRecord | null;
  readonly availability: readonly AvailabilityWindowRecord[];
}

export interface AvailabilityWindowRecord {
  readonly dayOfWeek: number;
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface WorkerListFilter {
  readonly verificationStatus?: string;
  readonly query?: string;
  readonly limit: number;
}

export interface WorkerProfileChanges {
  readonly displayName: string;
  readonly bio: string | null;
}

const WORKER_SELECT = sql`
  SELECT p.id,
         p.user_id AS "userId",
         p.display_name AS "displayName",
         p.bio,
         p.verification_status AS "verificationStatus",
         p.rating,
         p.version,
         p.created_at AS "createdAt",
         p.updated_at AS "updatedAt",
         COALESCE(
           array_agg(DISTINCT sk.service_id) FILTER (WHERE sk.service_id IS NOT NULL),
           '{}'
         ) AS "skillIds",
         (
           SELECT count(*)::int
           FROM reviews rv
           WHERE rv.reviewee_user_id = p.user_id AND rv.status = 'published'
         ) AS "ratingCount",
         area.latitude,
         area.longitude,
         area."radiusMeters",
         avail.rows AS availability
  FROM worker_profiles p
  LEFT JOIN worker_skills sk ON sk.worker_id = p.id
  LEFT JOIN LATERAL (
    SELECT ST_Y(a.center::geometry) AS latitude,
           ST_X(a.center::geometry) AS longitude,
           a.radius_meters AS "radiusMeters"
    FROM worker_service_areas a
    WHERE a.worker_id = p.id
    ORDER BY a.created_at DESC
    LIMIT 1
  ) area ON true
  LEFT JOIN LATERAL (
    -- jsonb, not json: only jsonb has an equality operator, so the aggregate
    -- below can participate in the outer GROUP BY.
    SELECT COALESCE(
             jsonb_agg(
               jsonb_build_object(
                 'dayOfWeek', w.weekday,
                 'startMinute', w.start_minute,
                 'endMinute', w.end_minute
               ) ORDER BY w.weekday, w.start_minute
             ),
             '[]'::jsonb
           ) AS rows
    FROM worker_availability w
    WHERE w.worker_id = p.id
  ) avail ON true
`;

interface WorkerRow {
  id: string;
  userId: string;
  displayName: string | null;
  bio: string | null;
  verificationStatus: string;
  rating: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  skillIds: string[];
  ratingCount: number;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  availability: AvailabilityWindowRecord[];
}

@Injectable()
export class WorkersRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async findByUserId(userId: string): Promise<WorkerRecord | null> {
    const result = await sql<WorkerRow>`
      ${WORKER_SELECT}
      WHERE p.user_id = ${userId}
      GROUP BY p.id, area.latitude, area.longitude, area."radiusMeters", avail.rows
    `.execute(this.db);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  }

  async findById(workerId: string): Promise<WorkerRecord | null> {
    const result = await sql<WorkerRow>`
      ${WORKER_SELECT}
      WHERE p.id = ${workerId}
      GROUP BY p.id, area.latitude, area.longitude, area."radiusMeters", avail.rows
    `.execute(this.db);
    const row = result.rows[0];
    return row ? toRecord(row) : null;
  }

  /** Serializes concurrent profile/area/availability writes for one worker. */
  async lockByUserId(trx: Transaction<DB>, userId: string): Promise<{ id: string; version: number } | null> {
    const result = await sql<{ id: string; version: number }>`
      SELECT id, version FROM worker_profiles WHERE user_id = ${userId} FOR UPDATE
    `.execute(trx);
    return result.rows[0] ?? null;
  }

  async updateProfile(
    trx: Transaction<DB>,
    workerId: string,
    expectedVersion: number,
    changes: WorkerProfileChanges,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE worker_profiles
      SET display_name = ${changes.displayName},
          bio = ${changes.bio},
          version = version + 1
      WHERE id = ${workerId} AND version = ${expectedVersion}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  /** Bumps the profile version for a child-table write in the same transaction. */
  async bumpVersion(
    trx: Transaction<DB>,
    workerId: string,
    expectedVersion: number,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE worker_profiles
      SET version = version + 1
      WHERE id = ${workerId} AND version = ${expectedVersion}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

  async replaceSkills(
    trx: Transaction<DB>,
    workerId: string,
    serviceIds: readonly string[],
  ): Promise<void> {
    await trx.deleteFrom('worker_skills').where('worker_id', '=', workerId).execute();
    if (serviceIds.length === 0) return;
    await trx
      .insertInto('worker_skills')
      .values(serviceIds.map((serviceId) => ({ worker_id: workerId, service_id: serviceId })))
      .execute();
  }

  async replaceServiceArea(
    trx: Transaction<DB>,
    workerId: string,
    area: ServiceAreaRecord,
  ): Promise<void> {
    await trx.deleteFrom('worker_service_areas').where('worker_id', '=', workerId).execute();
    await sql`
      INSERT INTO worker_service_areas (worker_id, center, radius_meters)
      VALUES (
        ${workerId},
        ST_SetSRID(ST_MakePoint(${area.longitude}, ${area.latitude}), 4326)::geography,
        ${area.radiusMeters}
      )
    `.execute(trx);
  }

  async replaceAvailability(
    trx: Transaction<DB>,
    workerId: string,
    windows: readonly AvailabilityWindowRecord[],
  ): Promise<void> {
    await trx.deleteFrom('worker_availability').where('worker_id', '=', workerId).execute();
    if (windows.length === 0) return;
    await trx
      .insertInto('worker_availability')
      .values(
        windows.map((window) => ({
          worker_id: workerId,
          weekday: window.dayOfWeek,
          start_minute: window.startMinute,
          end_minute: window.endMinute,
        })),
      )
      .execute();
  }

  async list(filter: WorkerListFilter): Promise<readonly WorkerRecord[]> {
    const status = filter.verificationStatus ?? null;
    const pattern = filter.query ? `%${filter.query.replace(/[%_\\]/g, '\\$&')}%` : null;
    const result = await sql<WorkerRow>`
      ${WORKER_SELECT}
      WHERE (${status}::text IS NULL OR p.verification_status = ${status})
        AND (${pattern}::text IS NULL OR p.display_name ILIKE ${pattern})
      GROUP BY p.id, area.latitude, area.longitude, area."radiusMeters", avail.rows
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows.map(toRecord);
  }

  async updateVerificationStatus(
    trx: Transaction<DB>,
    workerId: string,
    expectedVersion: number,
    status: string,
  ): Promise<boolean> {
    const result = await sql<{ id: string }>`
      UPDATE worker_profiles
      SET verification_status = ${status}, version = version + 1
      WHERE id = ${workerId} AND version = ${expectedVersion}
      RETURNING id
    `.execute(trx);
    return result.rows.length === 1;
  }

}

function toRecord(row: WorkerRow): WorkerRecord {
  return {
    id: row.id,
    userId: row.userId,
    displayName: row.displayName,
    bio: row.bio,
    verificationStatus: row.verificationStatus,
    rating: row.rating,
    ratingCount: row.ratingCount,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    skillIds: row.skillIds,
    serviceArea:
      row.latitude !== null && row.longitude !== null && row.radiusMeters !== null
        ? { latitude: row.latitude, longitude: row.longitude, radiusMeters: row.radiusMeters }
        : null,
    availability: row.availability,
  };
}
