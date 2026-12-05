import { sql, type Kysely } from 'kysely';

/** 0003 — catalog: categories, services, versioned requirement schemas. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE service_categories (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      slug        text NOT NULL UNIQUE,
      name        text NOT NULL,
      active      boolean NOT NULL DEFAULT true,
      sort_order  integer NOT NULL DEFAULT 0,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT service_categories_slug_format CHECK (slug ~ '^[a-z0-9-]+$')
    )
  `.execute(db);

  await sql`
    CREATE TABLE services (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      category_id  uuid NOT NULL REFERENCES service_categories(id) ON DELETE RESTRICT,
      slug         text NOT NULL UNIQUE,
      name         text NOT NULL,
      description  text,
      active       boolean NOT NULL DEFAULT true,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT services_slug_format CHECK (slug ~ '^[a-z0-9-]+$')
    )
  `.execute(db);

  await sql`
    CREATE TABLE requirement_schemas (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      service_id  uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
      version     integer NOT NULL CHECK (version > 0),
      schema      jsonb NOT NULL CHECK (jsonb_typeof(schema) = 'object'),
      created_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (service_id, version)
    )
  `.execute(db);

  await sql`CREATE INDEX services_category_idx ON services (category_id, active)`.execute(db);

  await sql`
    CREATE TRIGGER service_categories_set_updated_at BEFORE UPDATE ON service_categories
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TRIGGER services_set_updated_at BEFORE UPDATE ON services
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS requirement_schemas`.execute(db);
  await sql`DROP TABLE IF EXISTS services`.execute(db);
  await sql`DROP TABLE IF EXISTS service_categories`.execute(db);
}
