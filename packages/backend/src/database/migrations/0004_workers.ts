import { sql, type Kysely } from 'kysely';

/** 0004 — workers: profiles, verification, skills, service areas, availability. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE worker_profiles (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id              uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      display_name         text,
      bio                  text,
      verification_status  text NOT NULL DEFAULT 'unsubmitted'
                           CHECK (verification_status IN
                             ('unsubmitted', 'pending', 'verified', 'rejected', 'suspended')),
      rating               numeric(3, 2) CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5)),
      completed_jobs       integer NOT NULL DEFAULT 0 CHECK (completed_jobs >= 0),
      max_concurrent_jobs  integer NOT NULL DEFAULT 1 CHECK (max_concurrent_jobs > 0),
      version              integer NOT NULL DEFAULT 1 CHECK (version >= 1),
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE worker_skills (
      worker_id         uuid NOT NULL REFERENCES worker_profiles(id) ON DELETE CASCADE,
      service_id        uuid NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
      years_experience  integer NOT NULL DEFAULT 0 CHECK (years_experience >= 0),
      created_at        timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (worker_id, service_id)
    )
  `.execute(db);

  // Service areas are intentionally coarse: a centre and a radius, not a
  // home address. GiST supports radius/containment queries.
  await sql`
    CREATE TABLE worker_service_areas (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      worker_id      uuid NOT NULL REFERENCES worker_profiles(id) ON DELETE CASCADE,
      center         geography(Point, 4326) NOT NULL,
      radius_meters  integer NOT NULL CHECK (radius_meters BETWEEN 100 AND 100000),
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_at     timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE worker_availability (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      worker_id     uuid NOT NULL REFERENCES worker_profiles(id) ON DELETE CASCADE,
      weekday       smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
      start_minute  smallint NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
      end_minute    smallint NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
      created_at    timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT worker_availability_window CHECK (end_minute > start_minute),
      UNIQUE (worker_id, weekday, start_minute, end_minute)
    )
  `.execute(db);

  await sql`CREATE INDEX worker_profiles_status_idx ON worker_profiles (verification_status)`.execute(db);
  await sql`CREATE INDEX worker_skills_service_idx ON worker_skills (service_id)`.execute(db);
  await sql`CREATE INDEX worker_service_areas_gist ON worker_service_areas USING gist (center)`.execute(db);

  await sql`
    CREATE TRIGGER worker_profiles_set_updated_at BEFORE UPDATE ON worker_profiles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER worker_service_areas_set_updated_at BEFORE UPDATE ON worker_service_areas
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS worker_availability`.execute(db);
  await sql`DROP TABLE IF EXISTS worker_service_areas`.execute(db);
  await sql`DROP TABLE IF EXISTS worker_skills`.execute(db);
  await sql`DROP TABLE IF EXISTS worker_profiles`.execute(db);
}
