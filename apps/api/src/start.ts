import { type INestApplication, Logger } from '@nestjs/common';
import { configureApp } from './app';
import { type AppConfig, listenHost } from './config/config';
import { APP_CONFIG } from './config/config.module';
import { DB } from './db/db.module';
import { migrateToLatest } from './db/migrate';
import { createLogger, toLoggableError } from './http/logger';

/**
 * Starts a created application: migrates the database, then initializes the
 * modules and listens.
 *
 * @remarks
 * The schema is brought up to date before the application initializes its
 * modules and listens, so no request and no scheduled run sees an old schema
 * (research.md R20). The scheduler of the collector starts when the modules
 * are initialized, inside `listen`, before the HTTP server accepts a
 * connection. A failed migration stops the start: nothing is scheduled and
 * the server does not listen.
 *
 * The server listens on the address that {@link listenHost} gives for the
 * configuration: only the loopback interface with the public session secret
 * of `.env.example`, otherwise every interface.
 *
 * `main.ts` calls it with the application of `AppModule`; the tests call it
 * with an application whose configuration they override.
 *
 * @param app - The application, created and not yet initialized.
 * @param port - The port to listen on; `0` picks a free port.
 * @throws `MigrationError` if a migration fails, or the error of a module
 * that fails to initialize or of the server that fails to listen.
 */
export async function startApplication(
  app: INestApplication,
  port: number,
): Promise<void> {
  const applied = await migrateToLatest(app.get(DB));
  new Logger('Database').log(
    applied.length === 0
      ? 'The database is up to date'
      : `Applied migrations: ${applied.join(', ')}`,
  );
  configureApp(app);
  const host = listenHost(app.get<AppConfig>(APP_CONFIG));
  await (host === undefined ? app.listen(port) : app.listen(port, host));
}

/**
 * Logs a failed start as one JSON record and sets the exit code of the
 * process to 1.
 *
 * @remarks
 * A message the API did not write can hold a credential, such as the database
 * URL, so only the class and code of the error and of its causes, the messages
 * the API writes itself, and the stack frames are logged (FR-023). The process
 * is not ended here: it ends with the exit code once nothing is left to do.
 *
 * @param error - The error with which the start failed.
 */
export function reportFailedStart(error: unknown): void {
  const { summary, stack } = toLoggableError(error);
  createLogger().fatal(
    `The application failed to start: ${summary}`,
    stack,
    'Bootstrap',
  );
  process.exitCode = 1;
}
