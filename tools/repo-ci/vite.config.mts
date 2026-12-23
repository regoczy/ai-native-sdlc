import { defineConfig } from 'vitest/config';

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
    passWithNoTests: true,
  },
});
