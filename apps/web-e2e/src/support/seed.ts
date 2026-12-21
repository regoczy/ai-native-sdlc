import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test } from '@playwright/test';
import { SIGN_IN_ENV } from './environment';

/** The repository root, from which the Nx commands run. */
const WORKSPACE_ROOT = resolve(__dirname, '../../../..');

/**
 * The tag of a test that needs a golden dataset variant.
 *
 * @remarks
 * The Playwright project `variants` runs only the tests with this tag, one at
 * a time and after every other test; the project `chromium` runs every test
 * without it (`playwright.config.ts`).
 */
export const VARIANT_TAG = '@variant';

/**
 * A golden dataset that a test can load: `base`, which the global setup
 * loads before every run, or one of its variants (tools/seed/golden/README.md).
 */
export type Dataset = 'base' | 'mixed' | 'stale';

/**
 * Runs an Nx target from the repository root and stops the run if it fails.
 *
 * @remarks
 * The target gets the environment of the Playwright process and
 * {@link SIGN_IN_ENV}; Nx adds the values of `.env` that are not set there.
 *
 * @param command - The arguments of `pnpm nx`.
 * @throws An `Error` if the command exits with a non-zero code.
 */
export function runNx(command: string): void {
  execSync(`pnpm nx ${command}`, {
    cwd: WORKSPACE_ROOT,
    env: { ...process.env, ...SIGN_IN_ENV },
    stdio: 'inherit',
  });
}

/**
 * Replaces the facts and collection runs in the database with a golden
 * dataset, with `seed:load`.
 *
 * @param dataset - The dataset to load.
 * @throws An `Error` if the load fails.
 */
export function loadDataset(dataset: Dataset): void {
  runNx(`run seed:load -- --variant=${dataset}`);
}

/** The environment variable that holds the period of the load of `base`. */
const BASE_LOAD_PERIOD_VARIABLE = 'E2E_BASE_LOAD_PERIOD';

/**
 * Loads the golden dataset `base` and keeps the period of the load for
 * {@link baseLoadPeriod}.
 *
 * @remarks
 * Only for the global setup: Playwright starts the test processes after it,
 * and they get the environment variables that it sets.
 *
 * @throws An `Error` if the load fails.
 */
export function loadBaseForRun(): void {
  const from = new Date();
  loadDataset('base');
  const to = new Date();
  process.env[BASE_LOAD_PERIOD_VARIABLE] =
    `${from.toISOString()}/${to.toISOString()}`;
}

/**
 * Returns the period in which the global setup loaded the dataset `base`.
 *
 * @remarks
 * The last successful collection run of `base` finishes at the load time
 * (tools/seed/golden/README.md "Anchoring"), so its completion time lies in
 * this period.
 *
 * @returns The times directly before and after the load.
 * @throws An `Error` if the global setup did not run.
 */
export function baseLoadPeriod(): { readonly from: Date; readonly to: Date } {
  const period = process.env[BASE_LOAD_PERIOD_VARIABLE];
  if (!period) {
    throw new Error('The global setup has not loaded the dataset base.');
  }
  const [from, to] = period.split('/').map((time) => new Date(time));
  return { from, to };
}

/**
 * Declares a group of tests that run on a golden dataset variant.
 *
 * @remarks
 * The group gets {@link VARIANT_TAG}, so it runs in the project `variants`,
 * and each of its tests loads the variant first. The database keeps the
 * variant afterwards; the global setup of the next run loads `base` again.
 *
 * @param dataset - The variant the tests need.
 * @param title - The title of the group.
 * @param body - Declares the tests of the group.
 */
export function describeWithDataset(
  dataset: Exclude<Dataset, 'base'>,
  title: string,
  body: () => void,
): void {
  test.describe(title, { tag: VARIANT_TAG }, () => {
    test.beforeEach(() => {
      loadDataset(dataset);
    });
    body();
  });
}
