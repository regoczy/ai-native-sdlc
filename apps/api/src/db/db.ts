import { Logger } from '@nestjs/common';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool, type PoolClient } from 'pg';
import { toLoggableError } from '../http/logger';
import type { Database } from './tables';

/** The Kysely instance of the application, typed with its tables. */
export type Db = Kysely<Database>;

const logger = new Logger('Database');

/**
 * Creates a Kysely instance on a `pg` connection pool.
 *
 * @remarks
 * The pool connects on the first query, not here. A connection that is lost,
 * for example because PostgreSQL restarts, is logged and leaves the pool; a
 * query that was running on it fails, and the next query gets another
 * connection.
 *
 * @param databaseUrl - The PostgreSQL connection URL.
 */
export function createDb(databaseUrl: string): Db {
  const pool = new Pool({ connectionString: databaseUrl });
  // Without a listener, an error event would end the whole process. The pool
  // passes on the error of an idle connection only, so every connection has a
  // listener of its own, which logs it. This one has nothing left to do.
  pool.on('error', () => undefined);
  pool.on('connect', logLoss);
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

/** Logs the loss of a connection, which can emit more than one error, once. */
function logLoss(client: PoolClient): void {
  let logged = false;
  client.on('error', (error) => {
    if (logged) {
      return;
    }
    logged = true;
    // The message of a foreign error can hold a credential (FR-023).
    logger.warn(
      `A database connection was lost: ${toLoggableError(error).summary}`,
    );
  });
}
