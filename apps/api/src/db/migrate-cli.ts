import { parseConfig } from '../config/config';
import { toLoggableError } from '../http/logger';
import { createDb } from './db';
import { migrateToLatest } from './migrate';

/**
 * Entry point of `nx run api:migrate`: applies the pending migrations to the
 * database of `DATABASE_URL` without starting the application.
 *
 * @remarks
 * The application runs the same migrations itself at startup (`start.ts`).
 */
async function run(): Promise<void> {
  const db = createDb(parseConfig(process.env).databaseUrl);
  try {
    const applied = await migrateToLatest(db);
    console.log(
      applied.length === 0
        ? 'The database is up to date.'
        : `Applied migrations: ${applied.join(', ')}`,
    );
  } finally {
    await db.destroy();
  }
}

run().catch((error: unknown) => {
  // The same rule as a failed start of the application (start.ts): the message
  // of a configuration or migration error, which names the variable or the
  // migration, and the class and code of the database error behind it. The
  // message of the database error can hold a credential (FR-023).
  console.error(`Migration failed: ${toLoggableError(error).summary}`);
  process.exitCode = 1;
});
