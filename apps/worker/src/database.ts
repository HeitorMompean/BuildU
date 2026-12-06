import {
  Global,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  DATABASE_CONNECTION,
  createDatabase,
  databaseConfigFromEnv,
  type DatabaseHandle,
} from '@hs/backend';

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

const databaseProviders = [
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

/**
 * The pool is bound once, here, and is global because the feature modules the
 * worker imports (`OperationsModule`, `QuotesModule`) inject `DATABASE_CONNECTION`
 * without knowing about the composition root. A provider declared directly on
 * `WorkerModule` would only be visible to that module, which is why the worker
 * previously failed to boot with `UnknownDependenciesException`.
 */
@Global()
@Module({
  providers: [...databaseProviders],
  exports: [DATABASE_HANDLE, DATABASE_CONNECTION],
})
export class WorkerDatabaseModule {}
