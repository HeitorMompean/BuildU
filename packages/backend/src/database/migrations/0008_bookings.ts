import { sql, type Kysely } from 'kysely';

/** 0008 — bookings: assignment, schedule, versions, status history. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE bookings (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      job_id           uuid NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
      quote_id         uuid NOT NULL UNIQUE REFERENCES quotes(id) ON DELETE RESTRICT,
      customer_id      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      worker_id        uuid NOT NULL REFERENCES worker_profiles(id) ON DELETE RESTRICT,
      status           text NOT NULL DEFAULT 'pending_payment'
                       CHECK (status IN ('pending_payment', 'scheduled',
                         'in_progress', 'completed', 'cancelled', 'disputed')),
      scheduled_start  timestamptz NOT NULL,
      scheduled_end    timestamptz NOT NULL,
      currency         char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
      amount_minor     bigint NOT NULL CHECK (amount_minor > 0),
      version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT bookings_schedule_order CHECK (scheduled_end > scheduled_start)
    )
  `.execute(db);

  await sql`
    CREATE TABLE booking_status_history (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id     uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      from_status    text,
      to_status      text NOT NULL,
      actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
      reason         text,
      created_at     timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  // At most one live booking per job. Cancelled bookings stay as history and
  // do not block a re-posted job.
  await sql`
    CREATE UNIQUE INDEX bookings_one_live_per_job
    ON bookings (job_id)
    WHERE status <> 'cancelled'
  `.execute(db);

  await sql`CREATE INDEX bookings_worker_status_idx ON bookings (worker_id, status)`.execute(db);
  await sql`CREATE INDEX bookings_customer_status_idx ON bookings (customer_id, status)`.execute(db);
  await sql`CREATE INDEX bookings_schedule_idx ON bookings (scheduled_start)`.execute(db);
  await sql`CREATE INDEX booking_status_history_booking_idx ON booking_status_history (booking_id, created_at)`.execute(db);

  await sql`
    CREATE TRIGGER bookings_set_updated_at BEFORE UPDATE ON bookings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER booking_status_history_append_only
    BEFORE UPDATE OR DELETE ON booking_status_history
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS booking_status_history`.execute(db);
  await sql`DROP TABLE IF EXISTS bookings`.execute(db);
}
