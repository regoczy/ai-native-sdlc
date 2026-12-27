import { type INestApplication, Logger } from '@nestjs/common';
import { configureApp } from './app';
import { type AppConfig, listenHost } from './config/config';
import { APP_CONFIG } from './config/config.module';
import { DB } from './db/db.module';
import { migrateToLatest } from './db/migrate';
import { createLogger, toLoggableError } from './http/logger';

/** The signals that ask the process to stop: `docker stop`, and Ctrl+C. */
const STOP_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/**
 * Closes the application and ends the process when it gets a stop signal.
 *
 * @remarks
 * In a container the application is the process with ID 1, and Linux ignores
 * a signal for that process when it has no handler. Without this, Docker would
 * wait for its grace period and then kill the process.
 *
 * Closing the application clears the timers of the scheduler, and it waits for
 * the open requests and database transactions. The process then ends with exit
 * code 0. It does not wait for the rest of a collection run in progress: a
 * stop ends the run like a crash (ADR-0001). A failure to close is logged like
 * a failed start, and the exit code is 1.
 *
 * `enableShutdownHooks` of NestJS is not used, because it logs the message of
 * a failure to close, which can hold a credential (FR-023).
 *
 * @param app - The application, created and not yet started, so that a signal
 * during the migrations stops it too.
 */
export function stopOnSignal(app: INestApplication): void {
  for (const signal of STOP_SIGNALS) {
    process.once(signal, () => void stopApplication(app, signal));
  }
}

/** Closes the application and ends the process (see {@link stopOnSignal}). */
async function stopApplication(
  app: INestApplication,
  signal: NodeJS.Signals,
): Promise<void> {
  createLogger().log(`The application stops: ${signal}`, 'Bootstrap');
  try {
    await app.close();
  } catch (error) {
    logFatal('The application could not be closed after a stop signal', error);
    process.exit(1);
  }
  process.exit(0);
}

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
 * the server does not listen. A start that fails later, in `listen`, leaves
 * the timers of the scheduler: {@link reportFailedStart} closes the
 * application.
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
 * Ends a failed start: logs it as one JSON record, sets the exit code of the
 * process to 1, and closes the application.
 *
 * @remarks
 * A message the API did not write can hold a credential, such as the database
 * URL, so only the class and code of the error and of its causes, the messages
 * the API writes itself, and the stack frames are logged (FR-023).
 *
 * A start can fail after the modules are initialized, for example when the
 * port is in use: the scheduler of the collector has added its timers by then.
 * Closing the application clears them through the registry, ends the
 * connection pool, and closes the server, so that the process ends with the
 * exit code once nothing is left to do. The record and the exit code come
 * before the close, so that a failure to close hides neither. A failure to
 * close is logged as a second record, and the process is ended with exit code
 * 1, because a timer may still keep it alive.
 *
 * @param error - The error with which the start failed.
 * @param app - The application whose start failed; none if it was not created.
 */
export async function reportFailedStart(
  error: unknown,
  app?: INestApplication,
): Promise<void> {
  logFatal('The application failed to start', error);
  process.exitCode = 1;
  if (app === undefined) {
    return;
  }
  try {
    await app.close();
  } catch (closeError) {
    logFatal(
      'The application could not be closed after the failed start',
      closeError,
    );
    process.exit(1);
  }
}

/**
 * Logs an error of the start or the stop as one JSON record of the level
 * `fatal`.
 *
 * @param message - What failed, written by the API.
 * @param error - The error; only what {@link toLoggableError} keeps is logged.
 */
function logFatal(message: string, error: unknown): void {
  const { summary, stack } = toLoggableError(error);
  createLogger().fatal(`${message}: ${summary}`, stack, 'Bootstrap');
}
