import { sql, type Kysely } from 'kysely';

/**
 * 0001 — extensions and shared trigger functions only.
 *
 * No business tables here. PostGIS is required by jobs/workers; pgcrypto
 * supplies gen_random_uuid() on PostgreSQL versions where it is not built in.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`.execute(db);
  await sql`CREATE EXTENSION IF NOT EXISTS postgis`.execute(db);

  await sql`
    CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$
  `.execute(db);

  // Append-only tables (audit now, finance later) must reject UPDATE/DELETE
  // even for a role that was granted the privilege by mistake. Application
  // roles additionally receive no UPDATE/DELETE grant.
  await sql`
    CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      RAISE EXCEPTION '% is append-only', TG_TABLE_NAME
        USING ERRCODE = 'insufficient_privilege';
    END
    $fn$
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP FUNCTION IF EXISTS forbid_mutation()`.execute(db);
  await sql`DROP FUNCTION IF EXISTS set_updated_at()`.execute(db);
  // Extensions are intentionally left installed: other objects may depend on
  // them and dropping PostGIS would destroy geography columns.
}
