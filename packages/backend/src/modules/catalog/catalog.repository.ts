import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';

import type { DB } from '../../database/types.js';
import { DATABASE_CONNECTION } from '../identity/identity.repository.js';

export interface CategoryRecord {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
}

export interface ServiceRecord {
  readonly id: string;
  readonly categoryId: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly active: boolean;
  readonly requirementSchemaVersion: number | null;
  readonly requirementSchema: unknown;
}

export interface ServiceListFilter {
  readonly categoryId?: string;
  readonly query?: string;
  readonly cursor?: { readonly name: string; readonly id: string };
  readonly limit: number;
}

const SERVICE_SELECT = sql`
  SELECT s.id,
         s.category_id AS "categoryId",
         s.slug,
         s.name,
         s.description,
         s.active,
         req.version AS "requirementSchemaVersion",
         req.schema AS "requirementSchema"
  FROM services s
  LEFT JOIN LATERAL (
    SELECT version, schema
    FROM requirement_schemas rs
    WHERE rs.service_id = s.id
    ORDER BY version DESC
    LIMIT 1
  ) req ON true
`;

@Injectable()
export class CatalogRepository {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Kysely<DB>) {}

  async listCategories(): Promise<readonly CategoryRecord[]> {
    const result = await sql<CategoryRecord>`
      SELECT id, slug, name, sort_order AS "sortOrder", active
      FROM service_categories
      WHERE active = true
      ORDER BY sort_order ASC, name ASC, id ASC
    `.execute(this.db);
    return result.rows;
  }

  async listServices(filter: ServiceListFilter): Promise<readonly ServiceRecord[]> {
    const categoryId = filter.categoryId ?? null;
    const pattern = filter.query ? `%${filter.query.replace(/[%_\\]/g, '\\$&')}%` : null;
    const cursorName = filter.cursor?.name ?? null;
    const cursorId = filter.cursor?.id ?? null;
    const result = await sql<ServiceRecord>`
      ${SERVICE_SELECT}
      WHERE s.active = true
        AND (${categoryId}::uuid IS NULL OR s.category_id = ${categoryId}::uuid)
        AND (${pattern}::text IS NULL OR s.name ILIKE ${pattern})
        AND (
          ${cursorName}::text IS NULL
          OR (s.name, s.id) > (${cursorName}::text, ${cursorId}::uuid)
        )
      ORDER BY s.name ASC, s.id ASC
      LIMIT ${filter.limit}
    `.execute(this.db);
    return result.rows;
  }

  async findService(id: string): Promise<ServiceRecord | null> {
    const result = await sql<ServiceRecord>`
      ${SERVICE_SELECT}
      WHERE s.id = ${id} AND s.active = true
    `.execute(this.db);
    return result.rows[0] ?? null;
  }

  /** Used by the jobs module to validate a request against its catalog entry. */
  async findActiveService(id: string): Promise<ServiceRecord | null> {
    return this.findService(id);
  }
}
