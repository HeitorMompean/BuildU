import { sql, type Kysely } from 'kysely';

/**
 * 0018 — consumer inbox and request idempotency.
 *
 * SQS delivers at-least-once, so every consumer records `(consumer, message_key)`
 * and treats a second delivery as a no-op. Request idempotency stores the safe
 * response for a `(scope, key)` pair: a retry with the same payload fingerprint
 * replays it, while the same key with a different payload is a conflict. Only a
 * safe, already-authorized response body is stored — never credentials, tokens
 * or provider payloads.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE inbox_messages (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      consumer       text NOT NULL CHECK (consumer ~ '^[a-z][a-z0-9_]{1,63}$'),
      message_key    text NOT NULL CHECK (length(message_key) BETWEEN 1 AND 200),
      status         text NOT NULL DEFAULT 'processing'
                     CHECK (status IN ('processing', 'processed', 'failed')),
      attempts       integer NOT NULL DEFAULT 1 CHECK (attempts >= 1),
      first_seen_at  timestamptz NOT NULL,
      processed_at   timestamptz,
      last_error     text CHECK (last_error IS NULL OR length(last_error) <= 2000),
      updated_at     timestamptz NOT NULL DEFAULT now(),
      UNIQUE (consumer, message_key),
      CHECK (status <> 'processed' OR processed_at IS NOT NULL)
    )
  `.execute(db);

  await sql`
    CREATE INDEX inbox_messages_failed_idx
      ON inbox_messages (consumer, updated_at)
      WHERE status = 'failed'
  `.execute(db);
  await sql`
    CREATE TRIGGER inbox_messages_touch_updated_at BEFORE UPDATE ON inbox_messages
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);

  await sql`
    CREATE TABLE idempotency_keys (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      scope                text NOT NULL CHECK (length(scope) BETWEEN 1 AND 200),
      idempotency_key      text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
      request_fingerprint  text NOT NULL CHECK (request_fingerprint ~ '^[a-f0-9]{64}$'),
      status               text NOT NULL DEFAULT 'in_flight'
                           CHECK (status IN ('in_flight', 'completed', 'failed')),
      response_status      integer
                           CHECK (response_status IS NULL OR response_status BETWEEN 100 AND 599),
      response_body        jsonb,
      locked_until         timestamptz,
      expires_at           timestamptz NOT NULL,
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      UNIQUE (scope, idempotency_key),
      -- A completed record always has a replayable status; a failure has none.
      CHECK (status <> 'completed' OR response_status IS NOT NULL),
      CHECK (status <> 'in_flight' OR locked_until IS NOT NULL)
    )
  `.execute(db);

  await sql`
    CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at)
  `.execute(db);
  await sql`
    CREATE TRIGGER idempotency_keys_set_updated_at BEFORE UPDATE ON idempotency_keys
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);

  await sql`
    COMMENT ON TABLE inbox_messages IS
      'Consumer dedupe. A duplicate delivery of a processed message is a no-op; failed work may retry.'
  `.execute(db);
  await sql`
    COMMENT ON TABLE idempotency_keys IS
      'Request idempotency with payload fingerprint and safe stored response. Never stores secrets or payment payloads.'
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS idempotency_keys`.execute(db);
  await sql`DROP TABLE IF EXISTS inbox_messages`.execute(db);
}
