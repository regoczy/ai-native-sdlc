import { defineConfig, devices } from '@playwright/test';
import { SIGN_IN_ENV } from './src/support/environment';
import { VARIANT_TAG } from './src/support/seed';

const baseURL = 'http://localhost:4200';
const apiHealthURL = 'http://localhost:3000/api/health';
const reuseExistingServer = !process.env['CI'];

// Chromium against the web dev server, which proxies /api to the API. Both
// servers start before the global setup, which migrates the database and
// loads the golden dataset `base` (tasks.md T023, research.md R7).
export default defineConfig({
  testDir: './src',
  globalSetup: './src/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: [
    [process.env['CI'] ? 'line' : 'list'],
    // The JSON report that the traceability report reads
    // (contracts/traceability-report.md, "How the producer builds it"). A
    // relative path starts at the directory of this file.
    ['json', { outputFile: '../../dist/test-reports/playwright/report.json' }],
  ],
  use: {
    baseURL,
    trace: 'on-first-retry',
    // The tests prove that the page shows times in UTC, and the runner of CI
    // is in UTC. A browser in another zone, whose offset is never 0 and not a
    // whole number of hours, makes a time in the zone of the browser differ
    // from the expected one, on every machine.
    timezoneId: 'Asia/Kolkata',
  },
  projects: [
    {
      // Every test on the dataset `base`.
      name: 'chromium',
      grepInvert: new RegExp(VARIANT_TAG),
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // The tests on a dataset variant: after all others, one at a time,
      // because each of them replaces the data in the shared database.
      name: 'variants',
      grep: new RegExp(VARIANT_TAG),
      dependencies: ['chromium'],
      fullyParallel: false,
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      name: 'api',
      command: 'pnpm nx serve api',
      cwd: '../..',
      url: apiHealthURL,
      // No scheduled collection runs and no GitHub access: the tests see only
      // the golden dataset. The sign-in gets the placeholders of .env.example.
      env: { COLLECTOR_ENABLED: 'false', ...SIGN_IN_ENV },
      reuseExistingServer,
      timeout: 120_000,
    },
    {
      name: 'web',
      command: 'pnpm nx serve web',
      cwd: '../..',
      url: baseURL,
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
});
