import { loadDataset, runNx } from './support/seed';

/**
 * Prepares the database before the end-to-end tests: applies the migrations
 * and loads the golden dataset `base`.
 *
 * @remarks
 * Playwright starts the API and the web server before this function runs.
 * The API applies the migrations itself at startup; `api:migrate` is
 * repeated here so that the load never runs against an old schema, even when
 * a running API from an earlier session is reused.
 */
export default function globalSetup(): void {
  runNx('run api:migrate');
  loadDataset('base');
}
