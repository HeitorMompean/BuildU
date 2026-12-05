import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createTempDatabase,
  databaseAvailable,
  seedBase,
  type SeededBase,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { CatalogRepository } from './catalog.repository.js';

let temp: TempDatabase;
let base: SeededBase;
let repo: CatalogRepository;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r05_catalog');
  base = await seedBase(temp.db);
  repo = new CatalogRepository(temp.db);
  await temp.db
    .insertInto('requirement_schemas')
    .values([
      {
        service_id: base.serviceId,
        version: 1,
        schema: { required: ['urgency'], properties: { urgency: { type: 'string' } } },
      },
      {
        service_id: base.serviceId,
        version: 2,
        schema: {
          required: ['urgency', 'photos'],
          properties: { urgency: { type: 'string' }, photos: { type: 'integer' } },
          additionalProperties: false,
        },
      },
    ])
    .execute();
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('CatalogRepository (PostgreSQL)', () => {
  it('lists active categories in display order', async () => {
    const categories = await repo.listCategories();
    expect(categories.map((category) => category.id)).toContain(base.categoryId);
    expect(categories.every((category) => category.active)).toBe(true);
  });

  it('returns the newest requirement schema with the service', async () => {
    const service = await repo.findService(base.serviceId);
    expect(service?.requirementSchemaVersion).toBe(2);
    expect(service?.requirementSchema).toMatchObject({ required: ['urgency', 'photos'] });
  });

  it('filters by category, name and hides inactive services', async () => {
    const byCategory = await repo.listServices({ categoryId: base.categoryId, limit: 10 });
    expect(byCategory.map((row) => row.id)).toEqual([base.serviceId]);

    const byQuery = await repo.listServices({ query: 'fence', limit: 10 });
    expect(byQuery.map((row) => row.id)).toEqual([base.serviceId]);

    const miss = await repo.listServices({ query: 'no-such-service', limit: 10 });
    expect(miss).toHaveLength(0);

    await temp.db
      .updateTable('services')
      .set({ active: false })
      .where('id', '=', base.serviceId)
      .execute();
    expect(await repo.findService(base.serviceId)).toBeNull();
    expect(await repo.listServices({ limit: 10 })).toHaveLength(0);

    await temp.db
      .updateTable('services')
      .set({ active: true })
      .where('id', '=', base.serviceId)
      .execute();
  });

  it('pages by the opaque (name, id) cursor key', async () => {
    const second = await temp.db
      .insertInto('services')
      .values({ category_id: base.categoryId, slug: 'zz-second', name: 'Zzz second' })
      .returning('id')
      .executeTakeFirstOrThrow();
    try {
      const firstPage = await repo.listServices({ limit: 1 });
      expect(firstPage).toHaveLength(1);
      const last = firstPage[0]!;
      const secondPage = await repo.listServices({
        cursor: { name: last.name, id: last.id },
        limit: 10,
      });
      expect(secondPage.map((row) => row.id)).not.toContain(last.id);
      expect(secondPage.map((row) => row.id)).toContain(second.id);
    } finally {
      await temp.db.deleteFrom('services').where('id', '=', second.id).execute();
    }
  });
});
