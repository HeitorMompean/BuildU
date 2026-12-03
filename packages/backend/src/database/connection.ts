import { Kysely, PostgresDialect } from 'kysely';
import { Pool, type PoolConfig } from 'pg';

import type { DB } from './types.js';

export interface DatabaseConfig {
  connectionString: string;
  /** Maximum pool size; keep small relative to the RDS connection limit. */
  maxConnections?: number;
  /** Application name shown in pg_stat_activity, useful for lock diagnosis. */
  applicationName?: string;
  /** RDS requires TLS in staging/production; local test databases do not. */
  ssl?: boolean;
}

export interface DatabaseHandle {
  db: Kysely<DB>;
  pool: Pool;
  close: () => Promise<void>;
}

export function poolConfig(config: DatabaseConfig): PoolConfig {
  return {
    connectionString: config.connectionString,
    max: config.maxConnections ?? 10,
    application_name: config.applicationName ?? 'hs-api',
    ...(config.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  };
}

/**
 * Creates the process-wide Kysely instance. Repositories receive it through
 * dependency injection; no module creates its own pool.
 */
export function createDatabase(config: DatabaseConfig): DatabaseHandle {
  const pool = new Pool(poolConfig(config));
  const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  return {
    db,
    pool,
    close: async () => {
      await db.destroy();
    },
  };
}

export function databaseConfigFromEnv(env: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to create a database connection');
  }
  return {
    connectionString,
    ...(env.DATABASE_MAX_CONNECTIONS
      ? { maxConnections: Number(env.DATABASE_MAX_CONNECTIONS) }
      : {}),
    ssl: env.DATABASE_SSL === 'true',
    applicationName: env.DATABASE_APPLICATION_NAME ?? 'hs-api',
  };
}
