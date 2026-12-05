import { sql, type Kysely } from 'kysely';

/**
 * 0016 — core indexes and policies.
 *
 * pgvector-style RLS is deliberately not used: the API is the only database
 * client and authorization is enforced in the application. What is enforced
 * here is integration: query indexes, JSONB containment, and the documented
 * rule that no view ever exposes jobs.address_line or jobs.location.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // Open-work queues and expiry sweeps.
  await sql`
    CREATE INDEX jobs_open_status_idx ON jobs (status, created_at)
    WHERE status IN ('open', 'matching', 'awaiting_quote_selection')
  `.execute(db);
  await sql`
    CREATE INDEX opportunities_expiry_idx ON opportunities (expires_at)
    WHERE status = 'pending'
  `.execute(db);
  await sql`CREATE INDEX opportunities_pending_worker_idx ON opportunities (worker_id, expires_at) WHERE status = 'pending'`.execute(db);

  // Requirement filtering without scanning every job.
  await sql`CREATE INDEX jobs_requirements_gin ON jobs USING gin (requirements jsonb_path_ops)`.execute(db);

  await sql`CREATE INDEX payment_intents_created_idx ON payment_intents (created_at)`.execute(db);
  await sql`CREATE INDEX audit_events_action_idx ON audit_events (action, created_at DESC)`.execute(db);

  await sql`
    COMMENT ON TABLE jobs IS
      'Private service locations. Never expose address_line or location through a public view; coarse area only until assignment.'
  `.execute(db);
  await sql`
    COMMENT ON COLUMN jobs.location IS
      'Precise geography point (4326). Application must not serialize before assignment.'
  `.execute(db);
  await sql`
    COMMENT ON TABLE audit_events IS
      'Append-only. runtime role has INSERT/SELECT only; UPDATE/DELETE blocked by trigger.'
  `.execute(db);
  await sql`
    COMMENT ON COLUMN notification_devices.token_ciphertext IS
      'KMS-envelope-encrypted push token; raw tokens are never stored or logged.'
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX IF EXISTS audit_events_action_idx`.execute(db);
  await sql`DROP INDEX IF EXISTS payment_intents_created_idx`.execute(db);
  await sql`DROP INDEX IF EXISTS jobs_requirements_gin`.execute(db);
  await sql`DROP INDEX IF EXISTS opportunities_pending_worker_idx`.execute(db);
  await sql`DROP INDEX IF EXISTS opportunities_expiry_idx`.execute(db);
  await sql`DROP INDEX IF EXISTS jobs_open_status_idx`.execute(db);
  await sql`COMMENT ON TABLE jobs IS NULL`.execute(db);
  await sql`COMMENT ON COLUMN jobs.location IS NULL`.execute(db);
  await sql`COMMENT ON TABLE audit_events IS NULL`.execute(db);
  await sql`COMMENT ON COLUMN notification_devices.token_ciphertext IS NULL`.execute(db);
}
