import { Global, Module } from '@nestjs/common';
import { parseConfig } from './config';

/** Injection token of the validated `AppConfig`. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Provides the `AppConfig` parsed from the environment under the
 * {@link APP_CONFIG} token.
 *
 * @remarks
 * The environment is parsed when the application is created. Invalid
 * configuration throws a `ConfigError`, so the application stops before
 * it listens.
 */
@Global()
@Module({
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: () => parseConfig(process.env),
    },
  ],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
