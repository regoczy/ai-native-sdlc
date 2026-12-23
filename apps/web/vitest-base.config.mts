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
  },
});
