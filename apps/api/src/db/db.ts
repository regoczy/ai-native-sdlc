import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import type { Database } from './tables';

/** The Kysely instance of the application, typed with its tables. */
export type Db = Kysely<Database>;

/**
 * Creates a Kysely instance on a `pg` connection pool.
 *
 * @remarks
 * The pool connects on the first query, not here.
 *
 * @param databaseUrl - The PostgreSQL connection URL.
 */
export function createDb(databaseUrl: string): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: databaseUrl }),
    }),
  });
}
