import { sql, type Kysely } from 'kysely';

/** 0002 — identity: local users, role membership, consents, account status. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE users (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      cognito_sub   text NOT NULL UNIQUE,
      email         text,
      phone         text,
      display_name  text,
      status        text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'suspended', 'deleted')),
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT users_email_or_phone CHECK (email IS NOT NULL OR phone IS NOT NULL)
    )
  `.execute(db);

  await sql`
    CREATE TABLE user_roles (
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role        text NOT NULL CHECK (role IN ('customer', 'worker', 'admin')),
      granted_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, role)
    )
  `.execute(db);

  await sql`
    CREATE TABLE consents (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind        text NOT NULL,
      version     text NOT NULL,
      granted_at  timestamptz NOT NULL DEFAULT now(),
      revoked_at  timestamptz,
      CONSTRAINT consents_revoked_after_grant
        CHECK (revoked_at IS NULL OR revoked_at >= granted_at),
      UNIQUE (user_id, kind, version)
    )
  `.execute(db);

  await sql`CREATE INDEX users_status_idx ON users (status)`.execute(db);
  await sql`CREATE INDEX user_roles_role_idx ON user_roles (role)`.execute(db);
  await sql`CREATE INDEX consents_user_idx ON consents (user_id, kind)`.execute(db);

  await sql`
    CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS consents`.execute(db);
  await sql`DROP TABLE IF EXISTS user_roles`.execute(db);
  await sql`DROP TABLE IF EXISTS users`.execute(db);
}
