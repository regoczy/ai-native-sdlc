import { parseConfig } from '../config/config';
import { createDb } from './db';
import { migrateToLatest } from './migrate';

/**
 * Entry point of `nx run api:migrate`: applies the pending migrations to the
 * database of `DATABASE_URL` without starting the application.
 *
 * @remarks
 * The application runs the same migrations itself at startup (`main.ts`).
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
  // The message only: a configuration error names the variable without its
  // value (FR-023), and a migration error names the migration and the reason
  // the database gave.
  const reason =
    error instanceof Error && error.cause instanceof Error
      ? `: ${error.cause.message}`
      : '';
  console.error(
    `${error instanceof Error ? error.message : 'Migration failed'}${reason}`,
  );
  process.exitCode = 1;
});
