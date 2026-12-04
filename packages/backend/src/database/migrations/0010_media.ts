import { sql, type Kysely } from 'kysely';

/** 0010 — media: assets, ownership, random object keys, quarantine state. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE media_assets (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      purpose           text NOT NULL CHECK (purpose IN
                          ('job_photo', 'worker_document', 'avatar', 'dispute_evidence')),
      status            text NOT NULL DEFAULT 'quarantine'
                        CHECK (status IN ('quarantine', 'processing', 'ready',
                          'rejected', 'deleted')),
      object_key        text NOT NULL UNIQUE,
      content_type      text NOT NULL CHECK (content_type IN
                          ('image/jpeg', 'image/png', 'image/webp')),
      byte_size         bigint NOT NULL
                        CHECK (byte_size > 0 AND byte_size <= 10485760),
      checksum_sha256   char(64),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      ready_at          timestamptz,
      deleted_at        timestamptz,
      CONSTRAINT media_assets_deleted_state
        CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
    )
  `.execute(db);

  await sql`CREATE INDEX media_assets_owner_status_idx ON media_assets (owner_user_id, status)`.execute(db);
  await sql`CREATE INDEX media_assets_status_idx ON media_assets (status, created_at)`.execute(db);

  await sql`
    CREATE TRIGGER media_assets_set_updated_at BEFORE UPDATE ON media_assets
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS media_assets`.execute(db);
}
