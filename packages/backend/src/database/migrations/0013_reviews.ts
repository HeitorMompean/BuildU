import { sql, type Kysely } from 'kysely';

/** 0013 — reviews: one review per eligible booking and participant. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE reviews (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id        uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      reviewer_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      reviewee_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      rating            smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment           text,
      status            text NOT NULL DEFAULT 'published'
                        CHECK (status IN ('published', 'hidden')),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT reviews_not_self CHECK (reviewer_user_id <> reviewee_user_id),
      -- Duplicate review prevention is a database invariant, not a UI rule.
      UNIQUE (booking_id, reviewer_user_id)
    )
  `.execute(db);

  await sql`CREATE INDEX reviews_reviewee_idx ON reviews (reviewee_user_id, created_at DESC)`.execute(db);
  await sql`CREATE INDEX reviews_booking_idx ON reviews (booking_id)`.execute(db);

  await sql`
    CREATE TRIGGER reviews_set_updated_at BEFORE UPDATE ON reviews
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS reviews`.execute(db);
}
