import { sql, type Kysely } from 'kysely';

import type { DB } from './types.js';

export interface DatabaseRoles {
  /** Role used only by the standalone migration task; may run DDL. */
  migratorRole: string;
  /** Role used by API and worker tasks; DML only, no DDL, no history mutation. */
  runtimeRole: string;
}

const ROLE_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

/** Append-only tables: runtime may INSERT and SELECT but never UPDATE/DELETE. */
export const APPEND_ONLY_TABLES = [
  'audit_events',
  'job_status_history',
  'booking_status_history',
  'opportunity_events',
  'dispute_events',
] as const;

function assertRoleName(role: string): string {
  if (!ROLE_PATTERN.test(role)) {
    throw new Error(`invalid database role name: ${role}`);
  }
  return role;
}

/**
 * Creates the migrator and runtime roles if they do not exist and applies
 * least-privilege grants. Idempotent, so it can run after every migration
 * deployment. Must run as the database owner (or a sufficiently privileged
 * bootstrap user), never as the runtime role.
 */
export async function applyRoleGrants(adminDb: Kysely<DB>, roles: DatabaseRoles): Promise<void> {
  const migrator = sql.id(assertRoleName(roles.migratorRole));
  const runtime = sql.id(assertRoleName(roles.runtimeRole));

  for (const role of [roles.migratorRole, roles.runtimeRole]) {
    assertRoleName(role);
    const existing = await sql<{ present: boolean }>`
      SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${role}) AS present
    `.execute(adminDb);
    if (!existing.rows[0]?.present) {
      // The identifier is validated above; CREATE ROLE cannot take a bind
      // parameter, so this is the only safe way to template it.
      await sql.raw(`CREATE ROLE ${role} NOLOGIN`).execute(adminDb);
    }
  }

  await sql`GRANT USAGE ON SCHEMA public TO ${runtime}`.execute(adminDb);
  await sql`REVOKE CREATE ON SCHEMA public FROM ${runtime}`.execute(adminDb);
  await sql`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${runtime}`.execute(adminDb);
  await sql`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${runtime}`.execute(adminDb);
  await sql`REVOKE ALL ON TABLE kysely_migration, kysely_migration_lock FROM ${runtime}`.execute(adminDb);
  // PostGIS owns spatial_ref_sys; the application never reads or writes it.
  await sql`REVOKE ALL ON TABLE spatial_ref_sys FROM ${runtime}`.execute(adminDb);

  for (const table of APPEND_ONLY_TABLES) {
    await sql`REVOKE UPDATE, DELETE ON TABLE ${sql.id(table)} FROM ${runtime}`.execute(adminDb);
  }

  await sql`GRANT CREATE, USAGE ON SCHEMA public TO ${migrator}`.execute(adminDb);
  await sql`GRANT ALL ON ALL TABLES IN SCHEMA public TO ${migrator}`.execute(adminDb);
  await sql`GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO ${migrator}`.execute(adminDb);

  // Future tables created by the owner inherit the same grants.
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtime}`.execute(adminDb);
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${runtime}`.execute(adminDb);
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO ${migrator}`.execute(adminDb);
  await sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO ${migrator}`.execute(adminDb);
}
