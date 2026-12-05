import { describe, expect, it } from 'vitest';

import { CatalogService } from './catalog.service.js';
import type { CatalogRepository, ServiceRecord } from './catalog.repository.js';

const SERVICE_ID = '44444444-4444-4444-8444-444444444444';

function service(overrides: Partial<ServiceRecord> = {}): ServiceRecord {
  return {
    id: SERVICE_ID,
    categoryId: '55555555-5555-4555-8555-555555555555',
    slug: 'leak-repair',
    name: 'Leak repair',
    description: 'Fix a leak',
    active: true,
    requirementSchemaVersion: 3,
    requirementSchema: {
      required: ['urgency'],
      properties: { urgency: { type: 'string' }, photos: { type: 'integer' } },
      additionalProperties: false,
    },
    ...overrides,
  };
}

class FakeRepository {
  services: ServiceRecord[] = [service()];
  calls: Array<{ limit: number; cursor?: { name: string; id: string } }> = [];

  async listCategories() {
    return [{ id: 'c1', slug: 'plumbing', name: 'Plumbing', sortOrder: 1, active: true }];
  }

  async listServices(filter: { limit: number; cursor?: { name: string; id: string } }) {
    this.calls.push(filter);
    return this.services.slice(0, filter.limit);
  }

  async findService(id: string) {
    return this.services.find((row) => row.id === id) ?? null;
  }

  async findActiveService(id: string) {
    return this.findService(id);
  }
}

function build(services?: ServiceRecord[]) {
  const repo = new FakeRepository();
  if (services) repo.services = services;
  return { service: new CatalogService(repo as unknown as CatalogRepository), repo };
}

describe('CatalogService', () => {
  it('lists active categories in display order', async () => {
    const { service } = build();
    const result = await service.listCategories();
    expect(result.items).toEqual([
      { id: 'c1', slug: 'plumbing', name: 'Plumbing', sortOrder: 1, active: true },
    ]);
  });

  it('serializes an unknown price floor rather than inventing one', async () => {
    const { service } = build();
    const result = await service.getService(SERVICE_ID);
    expect(result.basePrice).toEqual({ amountMinor: '0', currency: 'XXX' });
    expect(result.durationMinutes).toBe(0);
    expect(result.requirementSchemaVersion).toBe('3');
  });

  it('returns not found for an unknown or inactive service', async () => {
    const { service } = build([]);
    await expect(service.getService(SERVICE_ID)).rejects.toMatchObject({
      code: 'SERVICE_NOT_FOUND',
      status: 404,
    });
  });

  it('rejects a malformed cursor', async () => {
    const { service } = build();
    await expect(service.listServices({ cursor: 'not-a-cursor' })).rejects.toMatchObject({
      code: 'INVALID_CURSOR',
    });
  });

  it('returns a next cursor only when another page exists', async () => {
    const second = service({ id: '66666666-6666-4666-8666-666666666666', name: 'Second' });
    const { service: svc, repo } = build([service(), second]);
    const page = await svc.listServices({ limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeTruthy();
    expect(repo.calls[0]?.limit).toBe(2);

    const decoded = JSON.parse(Buffer.from(page.nextCursor ?? '', 'base64url').toString('utf8')) as {
      name: string;
      id: string;
    };
    expect(decoded.id).toBe(SERVICE_ID);

    const last = await svc.listServices({ limit: 10 });
    expect(last.nextCursor).toBeNull();
  });

  it('validates required, typed and additional requirement keys', async () => {
    const { service: svc } = build();
    const schema = {
      required: ['urgency'],
      properties: { urgency: { type: 'string' }, photos: { type: 'integer' } },
      additionalProperties: false,
    };

    expect(svc.validateRequirements(schema, { urgency: 'today' })).toEqual([]);
    expect(svc.validateRequirements(schema, {})).toEqual([{ field: 'urgency', reason: 'required' }]);
    expect(svc.validateRequirements(schema, { urgency: 'today', photos: 'many' })).toEqual([
      { field: 'photos', reason: 'invalid_type' },
    ]);
    expect(svc.validateRequirements(schema, { urgency: 'today', extra: 'x' })).toEqual([
      { field: 'extra', reason: 'not_allowed' },
    ]);
  });

  it('treats a non-object schema as unconstrained', () => {
    const { service: svc } = build();
    expect(svc.validateRequirements(null, { anything: 'goes' })).toEqual([]);
  });
});
