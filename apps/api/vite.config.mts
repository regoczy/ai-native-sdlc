import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// NestJS relies on decorator metadata, which the default TypeScript transform
// of Vite does not emit. SWC emits it, for the build and for Vitest
// (research.md R14).
export default defineConfig({
  plugins: [swc.vite()],
  resolve: {
    tsconfigPaths: true,
  },
  build: {
    // A Node.js bundle of the application code and the workspace libraries;
    // packages from node_modules stay external.
    ssr: true,
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node26',
    sourcemap: true,
    rolldownOptions: {
      // main: the application. migrate: the `api:migrate` target, which
      // applies the migrations without starting the application.
      input: {
        main: 'src/main.ts',
        migrate: 'src/db/migrate-cli.ts',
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
    // Loads @nestjs/platform-express before the tests, outside the test
    // timeout (see the file).
    setupFiles: ['src/test-setup.ts'],
  },
});
