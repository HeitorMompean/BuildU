import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createTempDatabase,
  databaseAvailable,
  seedBase,
  type SeededBase,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { withTransaction } from '../../database/transaction.js';
import { IdentityRepository } from './identity.repository.js';

let temp: TempDatabase;
let base: SeededBase;
let repo: IdentityRepository;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r05_identity');
  base = await seedBase(temp.db);
  repo = new IdentityRepository(temp.db);
  await temp.db
    .insertInto('user_roles')
    .values({ user_id: base.customerId, role: 'customer' })
    .execute();
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('IdentityRepository (PostgreSQL)', () => {
  it('reads a user with aggregated local roles', async () => {
    const user = await repo.findById(base.customerId);
    expect(user).not.toBeNull();
    expect(user?.roles).toEqual(['customer']);
    expect(user?.status).toBe('active');
  });

  it('returns null for an unknown account', async () => {
    expect(await repo.findById('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('updates the profile without touching identity columns', async () => {
    const updated = await withTransaction(temp.db, (trx) =>
      repo.updateProfile(trx, base.customerId, { displayName: 'Renamed', phone: '+447700900123' }),
    );
    expect(updated.displayName).toBe('Renamed');
    expect(updated.phone).toBe('+447700900123');
    expect(updated.email).toContain('@example.test');
  });

  it('records, withdraws and re-grants the same consent document', async () => {
    const granted = await withTransaction(temp.db, (trx) =>
      repo.upsertConsent(trx, base.customerId, 'privacy', '2026-01', true),
    );
    expect(granted.revokedAt).toBeNull();

    const withdrawn = await withTransaction(temp.db, (trx) =>
      repo.upsertConsent(trx, base.customerId, 'privacy', '2026-01', false),
    );
    expect(withdrawn.id).toBe(granted.id);
    expect(withdrawn.revokedAt).not.toBeNull();

    const regranted = await withTransaction(temp.db, (trx) =>
      repo.upsertConsent(trx, base.customerId, 'privacy', '2026-01', true),
    );
    expect(regranted.revokedAt).toBeNull();

    const rows = await temp.db
      .selectFrom('consents')
      .select(['id'])
      .where('user_id', '=', base.customerId)
      .execute();
    expect(rows).toHaveLength(1);
  });

  it('serializes status changes through a row lock', async () => {
    const updated = await withTransaction(temp.db, async (trx) => {
      const locked = await repo.lockById(trx, base.customerId);
      expect(locked?.id).toBe(base.customerId);
      return repo.updateStatus(trx, base.customerId, 'suspended');
    });
    expect(updated.status).toBe('suspended');

    const reverted = await withTransaction(temp.db, (trx) =>
      repo.updateStatus(trx, base.customerId, 'active'),
    );
    expect(reverted.status).toBe('active');
  });

  it('filters the directory and flattens audit metadata', async () => {
    const rows = await repo.list({ status: 'active', limit: 10 });
    expect(rows.map((row) => row.id)).toContain(base.customerId);

    const miss = await repo.list({ status: 'suspended', limit: 10 });
    expect(miss.map((row) => row.id)).not.toContain(base.customerId);

    await sql`
      INSERT INTO audit_events (actor_user_id, actor_type, action, target_type, target_id, metadata)
      VALUES (
        ${base.customerId}, 'admin', 'admin.users.status_changed', 'user', ${base.customerId},
        '{"from":"active","to":"suspended"}'::jsonb
      )
    `.execute(temp.db);

    const audit = await repo.listAudit({ action: 'admin.users.status_changed', limit: 10 });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.targetId).toBe(base.customerId);
  });
});
