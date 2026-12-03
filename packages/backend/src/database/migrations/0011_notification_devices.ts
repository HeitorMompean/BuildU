import { sql, type Kysely } from 'kysely';

/** 0011 — notification devices: protected tokens and delivery preferences. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE notification_devices (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform          text NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
      -- The raw push token is never stored: only a hash for lookup and a
      -- ciphertext for sending (KMS envelope encryption lives in the app).
      token_hash        bytea NOT NULL,
      token_ciphertext  bytea NOT NULL,
      app_version       text,
      last_seen_at      timestamptz,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      UNIQUE (token_hash)
    )
  `.execute(db);

  await sql`
    CREATE TABLE notification_preferences (
      user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      push_enabled  boolean NOT NULL DEFAULT true,
      email_enabled boolean NOT NULL DEFAULT true,
      updated_at    timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`CREATE INDEX notification_devices_user_idx ON notification_devices (user_id)`.execute(db);

  await sql`
    CREATE TRIGGER notification_devices_set_updated_at BEFORE UPDATE ON notification_devices
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER notification_preferences_set_updated_at BEFORE UPDATE ON notification_preferences
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS notification_preferences`.execute(db);
  await sql`DROP TABLE IF EXISTS notification_devices`.execute(db);
}
