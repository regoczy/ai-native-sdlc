import { buildDataset, connect, loadDataset, parseLoadOptions } from './load';
import { describeError } from './loggable-error';

/**
 * Entry point of `nx run seed:load`: replaces the facts and collection runs
 * in the database of `DATABASE_URL` with a golden dataset.
 *
 * @remarks
 * Usage: `pnpm nx run seed:load -- --variant=base|mixed|stale`. It refuses to
 * run when `APP_ENV` is `production` (research.md R7).
 */
async function run(): Promise<void> {
  const options = parseLoadOptions(process.argv.slice(2), process.env);
  const dataset = buildDataset(options.variant, new Date());
  const db = connect(options.databaseUrl);
  try {
    await loadDataset(db, dataset);
  } finally {
    await db.destroy();
  }
  console.log(
    `Loaded the golden dataset "${options.variant}": ${dataset.changes.length} changes, ` +
      `${dataset.deployments.length} deployments, ${dataset.incidents.length} incidents, ` +
      `${dataset.collectionRuns.length} collection runs.`,
  );
}

run().catch((error: unknown) => {
  // The message of an option error, and only the class and code of an error
  // of the database driver, whose message can hold the connection URL
  // (FR-023).
  console.error(`Seed load failed: ${describeError(error)}`);
  process.exitCode = 1;
});
