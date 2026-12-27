import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  build: {
    // A Node.js bundle of each command; packages from node_modules stay
    // external.
    ssr: true,
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node26',
    sourcemap: true,
    rolldownOptions: {
      // Each entry is the script of the Nx target of the same name.
      input: {
        'ai-review-body': 'src/ai-review-body/main.ts',
        'check-fixes-change': 'src/check-fixes-change/main.ts',
        'check-health': 'src/check-health/main.ts',
        'deploy-progress': 'src/deploy-progress/main.ts',
        'deployment-record': 'src/deployment-record/main.ts',
        'traceability-report': 'src/traceability-report/main.ts',
        'validate-deploy-inputs':
          'src/deployment-record/validate-inputs-main.ts',
      },
      output: {
        format: 'cjs',
        entryFileNames: '[name].cjs',
        chunkFileNames: '[name]-[hash].cjs',
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // The default reporters, and the JSON report that the traceability report
    // reads (contracts/traceability-report.md, "How the producer builds it").
    reporters: [
      ...configDefaults.reporters,
      ['json', { outputFile: '../../dist/test-reports/vitest/repo-ci.json' }],
    ],
    passWithNoTests: true,
  },
});
