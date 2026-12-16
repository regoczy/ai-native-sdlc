import type { Kysely } from 'kysely';
import {
  type Migration,
  type MigrationProvider,
  Migrator,
} from 'kysely/migration';
import { SafeMessageError } from '../http/logger';

/**
 * The migrations of the application, keyed by name.
 *
 * @remarks
 * Every module in `./migrations` except its tests is a migration, named after
 * its file without the extension. Names start with a four-digit sequence
 * number (`0001_...`), and Kysely applies them in name order.
 *
 * Vite resolves the pattern at build time, so the bundle of the application
 * contains the migrations.
 */
export const MIGRATIONS: Readonly<Record<string, Migration>> =
  migrationsFromModules(
    import.meta.glob<Migration>(
      ['./migrations/*.ts', '!./migrations/*.spec.ts'],
      { eager: true },
    ),
  );

/**
 * Keys migration modules by their file name without the extension.
 *
 * @param modules - Migration modules keyed by their path, as
 * `import.meta.glob` returns them.
 */
export function migrationsFromModules(
  modules: Readonly<Record<string, Migration>>,
): Record<string, Migration> {
  return Object.fromEntries(
    Object.entries(modules).map(([path, migration]) => [
      path.replace(/^.*\//, '').replace(/\.ts$/, ''),
      migration,
    ]),
  );
}

/**
 * A migration failed; the message names the migration.
 *
 * @remarks
 * The message may be logged. The error of the database is the `cause`, and
 * its message is not logged, only its class and code.
 */
export class MigrationError extends SafeMessageError {
  override readonly name = 'MigrationError';
}

/**
 * Applies all pending database migrations in name order.
 *
 * @remarks
 * PostgreSQL supports transactional DDL, so Kysely applies all pending
 * migrations in a single transaction. If any migration fails, the whole
 * transaction is rolled back.
 *
 * Kysely holds a migration lock, so concurrent instances do not apply the
 * same migration twice.
 *
 * @param db - The database to migrate.
 * @param migrations - The migrations to apply; the application's
 * {@link MIGRATIONS} by default.
 * @returns The names of the applied migrations.
 * @throws {@link MigrationError} naming the migration that failed.
 */
export async function migrateToLatest(
  // The migrations do not depend on the table types of the application.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Kysely<any>,
  migrations: Readonly<Record<string, Migration>> = MIGRATIONS,
): Promise<string[]> {
  const provider: MigrationProvider = {
    getMigrations: () => Promise.resolve({ ...migrations }),
  };
  const { error, results = [] } = await new Migrator({
    db,
    provider,
  }).migrateToLatest();
  if (error !== undefined) {
    const failed = results.find((result) => result.status === 'Error');
    throw new MigrationError(
      failed === undefined
        ? 'Database migration failed'
        : `Database migration ${failed.migrationName} failed`,
      { cause: error },
    );
  }
  return results.map((result) => result.migrationName);
}
