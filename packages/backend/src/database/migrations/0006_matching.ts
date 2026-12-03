import { sql, type Kysely } from 'kysely';

/** 0006 — matching: candidate snapshots, opportunities, dispositions, ranking. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE matching_runs (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      job_id          uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      radius_meters   integer NOT NULL CHECK (radius_meters > 0),
      candidate_count integer NOT NULL DEFAULT 0 CHECK (candidate_count >= 0),
      created_at      timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE opportunities (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      job_id           uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      worker_id        uuid NOT NULL REFERENCES worker_profiles(id) ON DELETE CASCADE,
      matching_run_id  uuid REFERENCES matching_runs(id) ON DELETE SET NULL,
      status           text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'accepted', 'declined',
                         'expired', 'withdrawn')),
      score            numeric(6, 2) NOT NULL DEFAULT 0
                       CHECK (score >= 0 AND score <= 100),
      distance_meters  integer NOT NULL DEFAULT 0 CHECK (distance_meters >= 0),
      rank             integer CHECK (rank IS NULL OR rank >= 0),
      expires_at       timestamptz NOT NULL,
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now(),
      -- One opportunity per job/worker pair; re-matching updates, never duplicates.
      UNIQUE (job_id, worker_id)
    )
  `.execute(db);

  await sql`
    CREATE TABLE opportunity_events (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      opportunity_id  uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
      from_status     text,
      to_status       text NOT NULL,
      actor_user_id   uuid REFERENCES users(id) ON DELETE SET NULL,
      reason          text,
      created_at      timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`CREATE INDEX matching_runs_job_idx ON matching_runs (job_id, created_at)`.execute(db);
  await sql`CREATE INDEX opportunities_worker_status_idx ON opportunities (worker_id, status)`.execute(db);
  await sql`CREATE INDEX opportunities_job_status_idx ON opportunities (job_id, status)`.execute(db);
  await sql`CREATE INDEX opportunity_events_opportunity_idx ON opportunity_events (opportunity_id, created_at)`.execute(db);

  await sql`
    CREATE TRIGGER opportunities_set_updated_at BEFORE UPDATE ON opportunities
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER opportunity_events_append_only
    BEFORE UPDATE OR DELETE ON opportunity_events
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS opportunity_events`.execute(db);
  await sql`DROP TABLE IF EXISTS opportunities`.execute(db);
  await sql`DROP TABLE IF EXISTS matching_runs`.execute(db);
}
