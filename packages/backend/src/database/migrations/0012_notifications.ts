import { sql, type Kysely } from 'kysely';

/** 0012 — notifications: records, deliveries, provider ids, attempts. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE notifications (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind        text NOT NULL,
      -- Bodies are templates and data, never exact addresses or payment data.
      data        jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(data) = 'object'),
      created_at  timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE notification_deliveries (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      notification_id      uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
      device_id            uuid REFERENCES notification_devices(id) ON DELETE SET NULL,
      channel              text NOT NULL CHECK (channel IN ('push', 'email')),
      status               text NOT NULL DEFAULT 'queued'
                           CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
      provider_message_id  text,
      attempts             integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      last_error           text,
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT notification_deliveries_target
        CHECK (channel = 'email' OR device_id IS NOT NULL)
    )
  `.execute(db);

  await sql`CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC)`.execute(db);
  await sql`CREATE INDEX notification_deliveries_status_idx ON notification_deliveries (status, created_at)`.execute(db);
  await sql`CREATE INDEX notification_deliveries_notification_idx ON notification_deliveries (notification_id)`.execute(db);

  await sql`
    CREATE TRIGGER notification_deliveries_set_updated_at BEFORE UPDATE ON notification_deliveries
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS notification_deliveries`.execute(db);
  await sql`DROP TABLE IF EXISTS notifications`.execute(db);
}
