import { sql, type Kysely } from 'kysely';

/**
 * 0017 — transactional outbox and scheduled actions.
 *
 * Business transactions insert outbox rows in the same PostgreSQL transaction
 * as the aggregate change, so an event can never be published without the
 * change and never lost when the change commits. Delivery is at-least-once:
 * a dispatcher claims due rows with a lease (`FOR UPDATE SKIP LOCKED`), and an
 * expired lease is reclaimable after a crash.
 *
 * `scheduled_actions.due_at` is authoritative for time-based work. An external
 * trigger (EventBridge) only asks for a scan; it is not the schedule store, so
 * a missed tick delays work but never drops it.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE outbox_events (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_type        text NOT NULL
                        CHECK (event_type ~ '^[a-z][a-z0-9_]{1,63}(\.[a-z0-9_]{1,63})+$'),
      aggregate_type    text NOT NULL
                        CHECK (aggregate_type ~ '^[a-z][a-z0-9_]{1,63}$'),
      aggregate_id      uuid NOT NULL,
      payload           jsonb NOT NULL,
      dedupe_key        text
                        CHECK (dedupe_key IS NULL OR length(dedupe_key) BETWEEN 1 AND 200),
      occurred_at       timestamptz NOT NULL,
      available_at      timestamptz NOT NULL,
      attempts          integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      max_attempts      integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 50),
      lease_owner       text CHECK (lease_owner IS NULL OR length(lease_owner) BETWEEN 1 AND 200),
      lease_expires_at  timestamptz,
      processed_at      timestamptz,
      abandoned_at      timestamptz,
      last_error        text CHECK (last_error IS NULL OR length(last_error) <= 2000),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL)),
      CHECK (processed_at IS NULL OR abandoned_at IS NULL)
    )
  `.execute(db);

  // A producer that retries the same logical event must not publish it twice.
  await sql`
    CREATE UNIQUE INDEX outbox_events_dedupe_key_idx
      ON outbox_events (dedupe_key)
      WHERE dedupe_key IS NOT NULL
  `.execute(db);

  // Claim order: oldest available first. Terminal rows are excluded so the
  // partial index stays small as the table grows.
  await sql`
    CREATE INDEX outbox_events_claim_idx
      ON outbox_events (available_at, occurred_at, id)
      WHERE processed_at IS NULL AND abandoned_at IS NULL
  `.execute(db);
  await sql`
    CREATE INDEX outbox_events_lease_idx
      ON outbox_events (lease_expires_at)
      WHERE processed_at IS NULL AND abandoned_at IS NULL AND lease_expires_at IS NOT NULL
  `.execute(db);
  await sql`
    CREATE INDEX outbox_events_aggregate_idx
      ON outbox_events (aggregate_type, aggregate_id, occurred_at)
  `.execute(db);

  await sql`
    CREATE TABLE scheduled_actions (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      kind              text NOT NULL
                        CHECK (kind ~ '^[a-z][a-z0-9_]{1,63}(\.[a-z0-9_]{1,63})+$'),
      logical_key       text NOT NULL CHECK (length(logical_key) BETWEEN 1 AND 200),
      aggregate_type    text NOT NULL
                        CHECK (aggregate_type ~ '^[a-z][a-z0-9_]{1,63}$'),
      aggregate_id      uuid NOT NULL,
      payload           jsonb NOT NULL DEFAULT '{}'::jsonb,
      due_at            timestamptz NOT NULL,
      status            text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
      attempts          integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      max_attempts      integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 50),
      lease_owner       text CHECK (lease_owner IS NULL OR length(lease_owner) BETWEEN 1 AND 200),
      lease_expires_at  timestamptz,
      completed_at      timestamptz,
      failed_at         timestamptz,
      cancelled_at      timestamptz,
      last_error        text CHECK (last_error IS NULL OR length(last_error) <= 2000),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      -- One logical action per kind: re-scheduling updates the due time rather
      -- than queueing a duplicate.
      UNIQUE (kind, logical_key),
      CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL)),
      CHECK (status <> 'completed' OR completed_at IS NOT NULL),
      CHECK (status <> 'failed' OR failed_at IS NOT NULL),
      CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL)
    )
  `.execute(db);

  await sql`
    CREATE INDEX scheduled_actions_due_idx
      ON scheduled_actions (due_at, id)
      WHERE status = 'pending'
  `.execute(db);
  await sql`
    CREATE INDEX scheduled_actions_lease_idx
      ON scheduled_actions (lease_expires_at)
      WHERE status = 'pending' AND lease_expires_at IS NOT NULL
  `.execute(db);
  await sql`
    CREATE INDEX scheduled_actions_aggregate_idx
      ON scheduled_actions (aggregate_type, aggregate_id, status)
  `.execute(db);

  await sql`
    CREATE TRIGGER outbox_events_set_updated_at BEFORE UPDATE ON outbox_events
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER scheduled_actions_set_updated_at BEFORE UPDATE ON scheduled_actions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);

  await sql`
    COMMENT ON TABLE outbox_events IS
      'Transactional outbox. Insert in the same transaction as the aggregate change; dispatch at-least-once.'
  `.execute(db);
  await sql`
    COMMENT ON TABLE scheduled_actions IS
      'Authoritative due_at schedule. EventBridge only triggers scans, never the schedule itself.'
  `.execute(db);
  await sql`
    COMMENT ON COLUMN scheduled_actions.lease_expires_at IS
      'An expired lease is reclaimable: a crashed dispatcher cannot strand an action.'
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS scheduled_actions`.execute(db);
  await sql`DROP TABLE IF EXISTS outbox_events`.execute(db);
}
