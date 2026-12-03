import { sql, type Kysely } from 'kysely';

/** 0007 — quotes: worker quotes, immutable line items, expiry, one accepted per job. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE quotes (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      job_id       uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      worker_id    uuid NOT NULL REFERENCES worker_profiles(id) ON DELETE RESTRICT,
      status       text NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft', 'submitted', 'accepted',
                     'rejected', 'withdrawn', 'expired', 'superseded')),
      currency     char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
      total_minor  bigint NOT NULL CHECK (total_minor >= 0),
      expires_at   timestamptz NOT NULL,
      submitted_at timestamptz,
      version      integer NOT NULL DEFAULT 1 CHECK (version >= 1),
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      -- A worker has at most one quote per job; revisions mutate the draft.
      UNIQUE (job_id, worker_id),
      CONSTRAINT quotes_submitted_after_creation
        CHECK (submitted_at IS NULL OR submitted_at >= created_at)
    )
  `.execute(db);

  await sql`
    CREATE TABLE quote_line_items (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      quote_id           uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
      description        text NOT NULL,
      quantity           integer NOT NULL CHECK (quantity > 0),
      unit_amount_minor  bigint NOT NULL CHECK (unit_amount_minor >= 0),
      amount_minor       bigint NOT NULL CHECK (amount_minor >= 0),
      sort_order         integer NOT NULL DEFAULT 0,
      created_at         timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT quote_line_items_amount_matches
        CHECK (amount_minor = quantity::bigint * unit_amount_minor)
    )
  `.execute(db);

  // Acceptance is serialized in the application transaction; this partial
  // unique index is the database backstop for "one accepted quote per job".
  await sql`
    CREATE UNIQUE INDEX quotes_one_accepted_per_job
    ON quotes (job_id) WHERE status = 'accepted'
  `.execute(db);

  await sql`CREATE INDEX quotes_job_status_idx ON quotes (job_id, status)`.execute(db);
  await sql`CREATE INDEX quotes_worker_idx ON quotes (worker_id, created_at)`.execute(db);
  await sql`CREATE INDEX quote_line_items_quote_idx ON quote_line_items (quote_id, sort_order)`.execute(db);

  await sql`
    CREATE TRIGGER quotes_set_updated_at BEFORE UPDATE ON quotes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS quote_line_items`.execute(db);
  await sql`DROP TABLE IF EXISTS quotes`.execute(db);
}
