import type { Kysely, Transaction } from 'kysely';

import type { DB } from './types.js';

/**
 * Runs a unit of work in a single transaction. Cross-aggregate writes (quote
 * acceptance, booking assignment, payment reconciliation) must go through
 * this helper so they either commit together or not at all.
 */
export async function withTransaction<T>(
  db: Kysely<DB>,
  work: (trx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(work);
}
