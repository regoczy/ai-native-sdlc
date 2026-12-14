import {
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { createDb, type Db } from './db';

/** Injection token of the application's {@link Db} instance. */
export const DB = Symbol('DB');

/**
 * Provides the application's {@link Db} instance under the {@link DB} token,
 * built from the database URL of the validated configuration.
 */
@Global()
@Module({
  providers: [
    {
      provide: DB,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Db => createDb(config.databaseUrl),
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Closes the connection pool when the application closes. */
  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}
