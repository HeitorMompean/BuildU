import { sql, type Kysely } from 'kysely';

/** 0005 — jobs: requests, private locations, schedules, status history. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE jobs (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      customer_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      service_id      uuid NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
      status          text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft', 'open', 'matching',
                        'awaiting_quote_selection', 'booked', 'closed',
                        'cancelled', 'expired')),
      description     text NOT NULL,
      requirements    jsonb NOT NULL DEFAULT '{}'
                      CHECK (jsonb_typeof(requirements) = 'object'),
      -- Precise service location and address are private to the job. There is
      -- deliberately no public view that selects them.
      location        geography(Point, 4326) NOT NULL,
      address_line    text NOT NULL,
      access_notes    text,
      schedule_start  timestamptz,
      schedule_end    timestamptz,
      currency        char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
      budget_minor    bigint CHECK (budget_minor IS NULL OR budget_minor >= 0),
      version         integer NOT NULL DEFAULT 1 CHECK (version >= 1),
      created_at      timestamptz NOT NULL DEFAULT now(),
      updated_at      timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT jobs_schedule_order
        CHECK (schedule_end IS NULL OR schedule_start IS NULL OR schedule_end >= schedule_start)
    )
  `.execute(db);

  await sql`
    CREATE TABLE job_status_history (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      job_id         uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      from_status    text,
      to_status      text NOT NULL,
      actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
      reason         text,
      created_at     timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`CREATE INDEX jobs_location_gist ON jobs USING gist (location)`.execute(db);
  await sql`CREATE INDEX jobs_customer_status_idx ON jobs (customer_id, status)`.execute(db);
  await sql`CREATE INDEX jobs_service_status_idx ON jobs (service_id, status)`.execute(db);
  await sql`CREATE INDEX job_status_history_job_idx ON job_status_history (job_id, created_at)`.execute(db);

  await sql`
    CREATE TRIGGER jobs_set_updated_at BEFORE UPDATE ON jobs
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER job_status_history_append_only
    BEFORE UPDATE OR DELETE ON job_status_history
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS job_status_history`.execute(db);
  await sql`DROP TABLE IF EXISTS jobs`.execute(db);
}
