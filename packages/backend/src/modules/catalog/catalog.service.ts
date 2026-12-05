import { Injectable } from '@nestjs/common';

import { AppError } from '../../common/errors/app-error.js';
import { CatalogRepository, type ServiceRecord } from './catalog.repository.js';
import type {
  CategoryDto,
  CategoryListDto,
  ServiceDto,
  ServicePageDto,
  ServiceQueryDto,
} from './dto/catalog.dto.js';

const DEFAULT_LIMIT = 20;

/**
 * Contract/schema gaps worked around here (reported in the PR): migration
 * 0003 stores no indicative price or duration for a service, while the R04-G
 * `ServiceDto` requires both. They are serialized as an explicitly unknown
 * money value and 0 minutes rather than inventing a price; a DB-leased
 * migration must add `services.base_price_minor`/`duration_minutes` and the
 * currency source before clients can show a price floor.
 */
const UNKNOWN_MONEY = { amountMinor: '0', currency: 'XXX' } as const;

export interface RequirementViolation {
  readonly field: string;
  readonly reason: string;
}

@Injectable()
export class CatalogService {
  constructor(private readonly repo: CatalogRepository) {}

  async listCategories(): Promise<CategoryListDto> {
    const rows = await this.repo.listCategories();
    return { items: rows.map(toCategory) };
  }

  async listServices(query: ServiceQueryDto): Promise<ServicePageDto> {
    const limit = clampLimit(query.limit);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new AppError('INVALID_CURSOR', 'cursor is not valid', 400);

    const rows = await this.repo.listServices({
      ...(query.categoryId !== undefined ? { categoryId: query.categoryId } : {}),
      ...(query.query !== undefined ? { query: query.query } : {}),
      ...(cursor ? { cursor } : {}),
      limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toService),
      nextCursor: rows.length > limit && last ? encodeCursor({ name: last.name, id: last.id }) : null,
    };
  }

  async getService(id: string): Promise<ServiceDto> {
    const row = await this.repo.findService(id);
    if (!row) throw new AppError('SERVICE_NOT_FOUND', 'catalog service not found', 404);
    return toService(row);
  }

  /**
   * Scalar JSON-object view of a job contract service, used by the jobs module
   * so it never queries the catalog tables directly.
   */
  async findActiveServiceForRequest(id: string): Promise<ServiceRecord | null> {
    return this.repo.findActiveService(id);
  }

  /**
   * Validates a job requirement object against the service's latest
   * requirement schema. The schema is the documented JSON-Schema subset:
   * `required: string[]`, `properties: { key: { type } }` and
   * `additionalProperties: false`.
   */
  validateRequirements(schema: unknown, requirements: Record<string, string>): RequirementViolation[] {
    if (!isPlainObject(schema)) return [];
    const violations: RequirementViolation[] = [];
    const properties = isPlainObject(schema['properties']) ? schema['properties'] : null;

    const required = Array.isArray(schema['required']) ? schema['required'] : [];
    for (const key of required) {
      if (typeof key !== 'string') continue;
      if (!(key in requirements)) violations.push({ field: key, reason: 'required' });
    }

    if (properties) {
      for (const [key, value] of Object.entries(requirements)) {
        const definition = properties[key];
        if (!isPlainObject(definition)) {
          if (schema['additionalProperties'] === false) {
            violations.push({ field: key, reason: 'not_allowed' });
          }
          continue;
        }
        const reason = matchType(definition['type'], value);
        if (reason) violations.push({ field: key, reason });
      }
    }
    return violations;
  }
}

function matchType(type: unknown, value: string): string | null {
  if (typeof type !== 'string') return null;
  if (type === 'string') return null;
  if (type === 'integer') return /^-?\d+$/.test(value) ? null : 'invalid_type';
  if (type === 'number') return Number.isFinite(Number(value)) && value.trim() !== '' ? null : 'invalid_type';
  if (type === 'boolean') return value === 'true' || value === 'false' ? null : 'invalid_type';
  return null;
}

function toCategory(row: {
  id: string;
  slug: string;
  name: string;
  sortOrder: number;
  active: boolean;
}): CategoryDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    sortOrder: row.sortOrder,
    active: row.active,
  };
}

function toService(row: ServiceRecord): ServiceDto {
  return {
    id: row.id,
    categoryId: row.categoryId,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    basePrice: { ...UNKNOWN_MONEY },
    durationMinutes: 0,
    requirementSchemaVersion: String(row.requirementSchemaVersion ?? 0),
    active: row.active,
  };
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
}

function encodeCursor(value: { name: string; id: string }): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { name: string; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!isPlainObject(parsed)) return null;
    const name = parsed['name'];
    const id = parsed['id'];
    if (typeof name !== 'string' || typeof id !== 'string') return null;
    return { name, id };
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
