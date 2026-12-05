import { sql, type Kysely } from 'kysely';

/** 0015 — audit: append-only security/financial/privileged events. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE audit_events (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
      actor_type     text NOT NULL CHECK (actor_type IN
                       ('user', 'admin', 'system', 'provider')),
      action         text NOT NULL,
      target_type    text,
      target_id      uuid,
      -- Safe metadata only: no exact addresses, tokens, or payment payloads.
      metadata       jsonb NOT NULL DEFAULT '{}'
                     CHECK (jsonb_typeof(metadata) = 'object'),
      request_id     text,
      correlation_id text,
      created_at     timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`CREATE INDEX audit_events_created_idx ON audit_events (created_at DESC)`.execute(db);
  await sql`CREATE INDEX audit_events_target_idx ON audit_events (target_type, target_id)`.execute(db);
  await sql`CREATE INDEX audit_events_actor_idx ON audit_events (actor_user_id, created_at DESC)`.execute(db);

  // Append-only is enforced twice: this trigger (any role, including a
  // superuser) and the runtime role's lack of UPDATE/DELETE grants.
  await sql`
    CREATE TRIGGER audit_events_append_only
    BEFORE UPDATE OR DELETE ON audit_events
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS audit_events`.execute(db);
}
