import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import {
  createDatabase,
  databaseConfigFromEnv,
  type DatabaseHandle,
} from '@hs/backend/src/database/connection.js';
import { DATABASE_CONNECTION } from '@hs/backend/src/modules/identity/identity.repository.js';

/** Worker-local token for the pool handle the repositories do not see. */
export const DATABASE_HANDLE = Symbol.for('hs.worker.database.handle');

/**
 * The worker owns exactly one pool. Repositories receive `DATABASE_CONNECTION`
 * from the composition root, matching the API's contract, and the handle exists
 * only so shutdown can close the pool after the consumer has drained.
 */
@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_HANDLE) private readonly handle: DatabaseHandle) {}

  async onApplicationShutdown(): Promise<void> {
    await this.handle.close();
  }
}

export const databaseProviders = [
  {
    provide: DATABASE_HANDLE,
    useFactory: (): DatabaseHandle => {
      const config = databaseConfigFromEnv(process.env);
      return createDatabase({
        ...config,
        applicationName: process.env.DATABASE_APPLICATION_NAME ?? 'hs-worker',
      });
    },
  },
  {
    provide: DATABASE_CONNECTION,
    useFactory: (handle: DatabaseHandle) => handle.db,
    inject: [DATABASE_HANDLE],
  },
  DatabaseLifecycle,
];
