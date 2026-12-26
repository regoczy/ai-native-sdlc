import { configDefaults, defineConfig } from 'vitest/config';

// The Vitest options that the Angular unit-test builder of `web:test` adds to
// its own (the option `runnerConfig` of the target). The builder runs Vitest
// in the root of the workspace, so a relative path starts there.
export default defineConfig({
  test: {
    // The default reporters, and the JSON report that the traceability report
    // reads (contracts/traceability-report.md, "How the producer builds it").
    reporters: [
      ...configDefaults.reporters,
      ['json', { outputFile: 'dist/test-reports/vitest/web.json' }],
    ],
    env: {
      // The tests prove that the page shows times in UTC, and the runner of CI
      // is in UTC. Vitest sets this variable in every worker before a test
      // file is loaded, so a time in the local zone differs from the expected
      // one on every machine. The offset of this zone is never 0 and not a
      // whole number of hours, it differs in summer and winter, and it is
      // negative, so a date read at midnight UTC falls on the day before.
      TZ: 'America/St_Johns',
    },
  },
});
