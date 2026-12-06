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

/** API-local token for the pool handle the repositories do not see. */
export const DATABASE_HANDLE = Symbol.for('hs.api.database.handle');

/**
 * The API owns exactly one pool. Repositories receive `DATABASE_CONNECTION`
 * from the composition root, and the handle exists only so shutdown can close
 * the pool after the HTTP server stops accepting requests.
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
        applicationName: process.env.DATABASE_APPLICATION_NAME ?? 'hs-api',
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
 * API imports inject `DATABASE_CONNECTION` without knowing about the
 * composition root. A provider declared directly on `AppModule` would only be
 * visible to that module, so every feature module would fail to resolve it.
 */
@Global()
@Module({
  providers: [...databaseProviders],
  exports: [DATABASE_HANDLE, DATABASE_CONNECTION],
})
export class ApiDatabaseModule {}
