import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrateToLatest, migrations } from '../migrator.js';
import { createTempDatabase, databaseAvailable, type TempDatabase } from './helpers.js';

let temp: TempDatabase;

beforeAll(async () => {
  if (!databaseAvailable) return;
  temp = await createTempDatabase('hs_mig');
}, 60_000);

afterAll(async () => {
  await temp?.close();
});

describe.skipIf(!databaseAvailable)('migrations 0001-0018', () => {
  it('registers exactly 0001-0018 in order', () => {
    const names = Object.keys(migrations);
    expect(names).toHaveLength(18);
    expect(names[0]).toBe('0001_extensions_and_common');
    expect(names[15]).toBe('0016_core_indexes_and_policies');
    expect(names[16]).toBe('0017_outbox_and_scheduled_actions');
    expect(names[17]).toBe('0018_inbox_and_idempotency');
  });

  it('creates every application table', async () => {
    const result = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `.execute(temp.db);
    const tables = result.rows.map((row) => row.table_name);
    const expected = [
      'audit_events', 'booking_status_history', 'bookings', 'consents',
      'idempotency_keys', 'inbox_messages', 'outbox_events', 'scheduled_actions',
      'dispute_events', 'disputes', 'job_status_history', 'jobs',
      'matching_runs', 'media_assets', 'notification_deliveries',
      'notification_devices', 'notification_preferences', 'notifications',
      'opportunities', 'opportunity_events', 'payment_intents',
      'quote_line_items', 'quotes', 'requirement_schemas', 'reviews',
      'service_categories', 'services', 'user_roles', 'users',
      'worker_availability', 'worker_profiles', 'worker_service_areas',
      'worker_skills',
    ];
    for (const table of expected) expect(tables).toContain(table);
    // PostGIS installs spatial_ref_sys itself; it is excluded from app types.
  });

  it('is a no-op on the second run', async () => {
    const second = await migrateToLatest(temp.db);
    expect(second.applied).toHaveLength(0);
  });

  it('has the required indexes', async () => {
    const result = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `.execute(temp.db);
    const names = result.rows.map((row) => row.indexname);
    for (const index of [
      'jobs_location_gist',
      'worker_service_areas_gist',
      'jobs_requirements_gin',
      'quotes_one_accepted_per_job',
      'bookings_one_live_per_job',
      'disputes_one_active_per_booking',
      'opportunities_expiry_idx',
    ]) {
      expect(names).toContain(index);
    }
  });

  it('has the required check constraints', async () => {
    const result = await sql<{ conname: string }>`
      SELECT conname FROM pg_constraint WHERE contype = 'c'
    `.execute(temp.db);
    const names = result.rows.map((row) => row.conname);
    for (const constraint of [
      'jobs_schedule_order',
      'quote_line_items_amount_matches',
      'payment_intents_refund_within_amount',
      'reviews_not_self',
      'media_assets_deleted_state',
      'worker_availability_window',
    ]) {
      expect(names).toContain(constraint);
    }
  });

  it('never exposes private location or address through a view', async () => {
    // Only PostGIS's own introspection views may exist; the application adds
    // none, so no view can leak the private address or point.
    const views = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.views WHERE table_schema = 'public'
      ORDER BY table_name
    `.execute(temp.db);
    expect(views.rows.map((row) => row.table_name)).toEqual([
      'geography_columns',
      'geometry_columns',
    ]);

    const exposed = await sql<{ count: string }>`
      SELECT count(*)::text AS count
      FROM information_schema.view_column_usage v
      WHERE v.table_schema = 'public'
        AND v.table_name = 'jobs'
        AND v.column_name IN ('address_line', 'location')
    `.execute(temp.db);
    expect(exposed.rows[0]?.count).toBe('0');
  });
});
