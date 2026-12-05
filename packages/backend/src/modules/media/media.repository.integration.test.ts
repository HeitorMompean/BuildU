import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createTempDatabase,
  databaseAvailable,
  seedBase,
  seedJob,
  type SeededBase,
  type TempDatabase,
} from '../../database/__tests__/helpers.js';
import { withTransaction } from '../../database/transaction.js';
import { MediaRepository } from './media.repository.js';

let temp: TempDatabase;
let base: SeededBase;
let repo: MediaRepository;
let assetId: string;
let jobId: string;
let disputeId: string;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_r06_media');
  base = await seedBase(temp.db);
  repo = new MediaRepository(temp.db);
  jobId = await seedJob(temp.db, base);

  assetId = randomUUID();
  await withTransaction(temp.db, (trx) =>
    repo.insert(trx, {
      id: assetId,
      ownerUserId: base.customerId,
      purpose: 'job_photo',
      objectKey: `quarantine/${assetId}/token`,
      contentType: 'image/png',
      byteSize: 1234,
      checksumSha256: 'a'.repeat(64),
    }),
  );

  // A dispute requires a booking, which requires an accepted quote.
  const quote = await sql<{ id: string }>`
    INSERT INTO quotes (
      job_id, worker_id, status, currency, total_minor, expires_at, submitted_at
    )
    VALUES (
      ${jobId}::uuid, ${base.workerId}::uuid, 'accepted', 'USD', 1000,
      now() + interval '1 day', now()
    )
    RETURNING id
  `.execute(temp.db);
  const quoteId = quote.rows[0]!.id;
  const booking = await sql<{ id: string }>`
    INSERT INTO bookings (
      job_id, quote_id, customer_id, worker_id, status,
      scheduled_start, scheduled_end, currency, amount_minor
    )
    VALUES (
      ${jobId}::uuid, ${quoteId}::uuid, ${base.customerId}::uuid,
      ${base.workerId}::uuid, 'scheduled',
      now() + interval '1 day', now() + interval '1 day 2 hours', 'USD', 1000
    )
    RETURNING id
  `.execute(temp.db);
  const bookingId = booking.rows[0]!.id;
  const dispute = await sql<{ id: string }>`
    INSERT INTO disputes (booking_id, opened_by_user_id, reason)
    VALUES (${bookingId}::uuid, ${base.customerId}::uuid, 'damaged fence')
    RETURNING id
  `.execute(temp.db);
  disputeId = dispute.rows[0]!.id;
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('MediaRepository (PostGIS)', () => {
  it('inserts a quarantined asset with a server-chosen key', async () => {
    const asset = await repo.findById(assetId);
    expect(asset).not.toBeNull();
    expect(asset?.status).toBe('quarantine');
    expect(asset?.ownerUserId).toBe(base.customerId);
    expect(asset?.purpose).toBe('job_photo');
    expect(asset?.byteSize).toBe(1234);
    expect(asset?.checksumSha256).toBe('a'.repeat(64));
    expect(asset?.readyAt).toBeNull();
    expect(asset?.deletedAt).toBeNull();
  });

  it('locks the row inside a transaction', async () => {
    const locked = await withTransaction(temp.db, (trx) => repo.lockById(trx, assetId));
    expect(locked?.id).toBe(assetId);
    expect(await withTransaction(temp.db, (trx) => repo.lockById(trx, randomUUID()))).toBeNull();
  });

  it('moves quarantine -> processing -> ready with processed metadata', async () => {
    const started = await withTransaction(temp.db, (trx) => repo.markProcessing(trx, assetId));
    expect(started).toBe(true);
    expect(await withTransaction(temp.db, (trx) => repo.markProcessing(trx, assetId))).toBe(false);

    const ready = await withTransaction(temp.db, (trx) =>
      repo.markReady(trx, assetId, { byteSize: 999, checksumSha256: 'b'.repeat(64) }),
    );
    expect(ready).toBe(true);

    const asset = await repo.findById(assetId);
    expect(asset?.status).toBe('ready');
    expect(asset?.byteSize).toBe(999);
    expect(asset?.checksumSha256).toBe('b'.repeat(64));
    expect(asset?.readyAt).not.toBeNull();
  });

  it('rejects and later re-approves an asset', async () => {
    expect(await withTransaction(temp.db, (trx) => repo.markRejected(trx, assetId))).toBe(true);
    expect((await repo.findById(assetId))?.status).toBe('rejected');

    expect(
      await withTransaction(temp.db, (trx) =>
        repo.markReady(trx, assetId, { byteSize: 999, checksumSha256: 'b'.repeat(64) }),
      ),
    ).toBe(true);
    expect((await repo.findById(assetId))?.status).toBe('ready');
  });

  it('lists assets for operators with filters and limits', async () => {
    const rows = await repo.listForAdmin({ limit: 10 });
    expect(rows.map((row) => row.id)).toContain(assetId);

    const filtered = await repo.listForAdmin({ status: 'quarantine', limit: 10 });
    expect(filtered.every((row) => row.status === 'quarantine')).toBe(true);

    const limited = await repo.listForAdmin({ limit: 1 });
    expect(limited.length).toBeLessThanOrEqual(1);
  });

  it('reads job ownership without exposing private location', async () => {
    const job = await repo.findJobAccess(jobId);
    expect(job?.customerId).toBe(base.customerId);
    expect(job).not.toHaveProperty('location');
    expect(await repo.findJobAccess(randomUUID())).toBeNull();
  });

  it('looks up worker profiles and dispute participants', async () => {
    expect(await repo.workerProfileExistsForUser(base.workerUserId)).toBe(true);
    expect(await repo.workerProfileExistsForUser(base.customerId)).toBe(false);

    const dispute = await repo.findDisputeAccess(disputeId);
    expect(dispute?.customerId).toBe(base.customerId);
    expect(dispute?.workerUserId).toBe(base.workerUserId);
    expect(await repo.findDisputeAccess(randomUUID())).toBeNull();
  });

  it('soft-deletes exactly once', async () => {
    expect(await withTransaction(temp.db, (trx) => repo.markDeleted(trx, assetId))).toBe(true);
    expect(await withTransaction(temp.db, (trx) => repo.markDeleted(trx, assetId))).toBe(false);

    const asset = await repo.findById(assetId);
    expect(asset?.status).toBe('deleted');
    expect(asset?.deletedAt).not.toBeNull();
  });

  it('enforces the media size constraint in the schema', async () => {
    await expect(
      withTransaction(temp.db, (trx) =>
        repo.insert(trx, {
          id: randomUUID(),
          ownerUserId: base.customerId,
          purpose: 'job_photo',
          objectKey: 'quarantine/invalid/token',
          contentType: 'image/png',
          byteSize: 11 * 1024 * 1024,
          checksumSha256: 'c'.repeat(64),
        }),
      ),
    ).rejects.toBeTruthy();
  });
});
