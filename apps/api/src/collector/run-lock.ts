import type { CompiledQuery } from 'kysely';
import { Client } from 'pg';
import { SafeMessageError } from '../http/logger';

/**
 * The key of the advisory lock of the collector.
 *
 * @remarks
 * An arbitrary number. It must stay the same, and nothing else may use it as an
 * advisory lock in this database.
 */
export const RUN_LOCK_KEY = 5_218_001;

/** The connection that holds the lock was lost, so another run may start. */
export class RunLockLostError extends SafeMessageError {
  override readonly name = 'RunLockLostError';
}

/** The lock that one collection run holds. */
export interface RunLock {
  /**
   * Aborts with a {@link RunLockLostError} when the connection of the lock is
   * lost.
   */
  readonly lost: AbortSignal;
  /**
   * Executes a query on the connection that holds the lock.
   *
   * @remarks
   * The query can only run while the lock is held: if the connection is lost,
   * the query fails with it.
   *
   * @param query - The compiled query.
   * @returns The rows of the result.
   * @throws The error of the database if the query fails.
   */
  execute<T>(query: CompiledQuery<T>): Promise<T[]>;
  /** Releases the lock and closes its connection; never rejects. */
  release(): Promise<void>;
}

/**
 * Takes the session-level advisory lock of the collector, if it is free
 * (research.md R2).
 *
 * @remarks
 * The lock has a connection of its own and not one of the pool: PostgreSQL
 * releases the lock when this connection ends, so neither a crash nor a lost
 * connection leaves it behind.
 *
 * @param databaseUrl - The PostgreSQL connection URL.
 * @returns The lock, or `null` if another run holds it.
 * @throws The error of the database if the connection or the query fails.
 */
export async function acquireRunLock(
  databaseUrl: string,
): Promise<RunLock | null> {
  const client = new Client({ connectionString: databaseUrl });
  const lost = new AbortController();
  // Without a listener, a lost connection would end the whole process.
  client.on('error', (error) => {
    lost.abort(
      new RunLockLostError('The connection that holds the run lock was lost', {
        cause: error,
      }),
    );
  });
  try {
    await client.connect();
    const { rows } = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1) as locked',
      [RUN_LOCK_KEY],
    );
    if (!rows[0].locked) {
      await close(client);
      return null;
    }
  } catch (error) {
    await close(client);
    throw error;
  }
  return {
    lost: lost.signal,
    execute: async <T>({ sql, parameters }: CompiledQuery<T>) => {
      const { rows } = await client.query(sql, [...parameters]);
      return rows as T[];
    },
    release: async () => {
      try {
        // The server ends a closed session a moment later; the explicit unlock
        // lets the next run start at once.
        await client.query('select pg_advisory_unlock($1)', [RUN_LOCK_KEY]);
      } catch {
        // The connection is lost, and the lock with it.
      }
      await close(client);
    },
  };
}

/** Closes a connection that may be broken already. */
async function close(client: Client): Promise<void> {
  try {
    await client.end();
  } catch {
    // Nothing is left to close.
  }
}
