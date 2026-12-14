import type { Kysely } from 'kysely';
import {
  type Migration,
  type MigrationProvider,
  Migrator,
} from 'kysely/migration';

// The migrations of the application: every module in ./migrations except its
// tests, keyed by file name without the extension. Vite resolves the pattern
// at build time, so the bundle of the application contains the migrations.
// Names start with a four-digit sequence number (0001_...), and Kysely applies
// them in name order.
export const MIGRATIONS: Readonly<Record<string, Migration>> =
  migrationsFromModules(
    import.meta.glob<Migration>(
      ['./migrations/*.ts', '!./migrations/*.spec.ts'],
      { eager: true },
    ),
  );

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

export class MigrationError extends Error {
  override readonly name = 'MigrationError';
}

// Applies every migration that the database does not have yet, in name order.
// PostgreSQL has transactional DDL, so Kysely applies the pending migrations in
// one transaction: if one fails, none of them is applied. Kysely holds a lock
// while it migrates, so two instances that start together do not apply a
// migration twice.
// Returns the names of the migrations it applied.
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
