import { sql, type Kysely } from 'kysely';

/**
 * 0009 — provider-neutral payment intents only.
 *
 * No Wix-specific columns and no ledger here (rounds 11+). The provider
 * reference is opaque and the correlation id is server-generated.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE payment_intents (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id          uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE RESTRICT,
      amount_minor        bigint NOT NULL CHECK (amount_minor > 0),
      refunded_minor      bigint NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0),
      currency            char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
      status              text NOT NULL DEFAULT 'created'
                          CHECK (status IN ('created', 'checkout_pending', 'paid',
                            'cancelled', 'failed', 'refund_pending',
                            'partially_refunded', 'refunded')),
      provider            text,
      provider_reference  text UNIQUE,
      correlation_id      uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT payment_intents_refund_within_amount
        CHECK (refunded_minor <= amount_minor)
    )
  `.execute(db);

  await sql`CREATE INDEX payment_intents_status_idx ON payment_intents (status)`.execute(db);
  await sql`CREATE INDEX payment_intents_provider_idx ON payment_intents (provider, provider_reference)`.execute(db);

  await sql`
    CREATE TRIGGER payment_intents_set_updated_at BEFORE UPDATE ON payment_intents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS payment_intents`.execute(db);
}
