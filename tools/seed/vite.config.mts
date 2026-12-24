import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  build: {
    // A Node.js bundle of the loader and the golden dataset; packages from
    // node_modules stay external.
    ssr: true,
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node26',
    sourcemap: true,
    rolldownOptions: {
      // load: the `seed:load` target.
      input: {
        load: 'src/load-cli.ts',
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
    include: ['src/**/*.spec.ts', 'golden/**/*.spec.ts'],
    // The default reporters, and the JSON report that the traceability report
    // reads (contracts/traceability-report.md, "How the producer builds it").
    reporters: [
      ...configDefaults.reporters,
      ['json', { outputFile: '../../dist/test-reports/vitest/seed.json' }],
    ],
    passWithNoTests: true,
  },
});
