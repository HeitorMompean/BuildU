import { sql, type Kysely } from 'kysely';

/**
 * 0014 — disputes as a separate association.
 *
 * data-and-api-spec §3 lets the Round 2 domain model choose between a booking
 * status and a separate dispute record. This schema uses the separate record
 * (booking.dispute_id + disputes.booking_id) and keeps booking.status as the
 * lifecycle state, so a booking can complete while a dispute is under review.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE disputes (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id           uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
      opened_by_user_id    uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      status               text NOT NULL DEFAULT 'open'
                           CHECK (status IN ('open', 'under_review', 'resolved', 'closed')),
      reason               text NOT NULL,
      resolution_summary   text,
      resolved_by_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
      resolved_at          timestamptz,
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT disputes_resolution_fields
        CHECK ((status IN ('resolved', 'closed')) =
          (resolution_summary IS NOT NULL AND resolved_at IS NOT NULL))
    )
  `.execute(db);

  await sql`
    CREATE TABLE dispute_events (
      id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      dispute_id      uuid NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
      from_status     text,
      to_status       text NOT NULL,
      actor_user_id   uuid REFERENCES users(id) ON DELETE SET NULL,
      note            text,
      created_at      timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  // At most one active dispute per booking; resolved/closed disputes remain as
  // history and allow a later dispute on the same booking if policy permits.
  await sql`
    CREATE UNIQUE INDEX disputes_one_active_per_booking
    ON disputes (booking_id) WHERE status IN ('open', 'under_review')
  `.execute(db);

  // Booking keeps its lifecycle status and points at the dispute record.
  await sql`ALTER TABLE bookings ADD COLUMN dispute_id uuid`.execute(db);
  await sql`
    ALTER TABLE bookings
    ADD CONSTRAINT bookings_dispute_fk FOREIGN KEY (dispute_id)
    REFERENCES disputes(id) ON DELETE SET NULL
  `.execute(db);
  await sql`CREATE UNIQUE INDEX bookings_dispute_unique ON bookings (dispute_id) WHERE dispute_id IS NOT NULL`.execute(db);

  await sql`CREATE INDEX disputes_booking_idx ON disputes (booking_id, created_at)`.execute(db);
  await sql`CREATE INDEX disputes_status_idx ON disputes (status)`.execute(db);
  await sql`CREATE INDEX dispute_events_dispute_idx ON dispute_events (dispute_id, created_at)`.execute(db);

  await sql`
    CREATE TRIGGER disputes_set_updated_at BEFORE UPDATE ON disputes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER dispute_events_append_only
    BEFORE UPDATE OR DELETE ON dispute_events
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE bookings DROP COLUMN IF EXISTS dispute_id`.execute(db);
  await sql`DROP TABLE IF EXISTS dispute_events`.execute(db);
  await sql`DROP TABLE IF EXISTS disputes`.execute(db);
}
