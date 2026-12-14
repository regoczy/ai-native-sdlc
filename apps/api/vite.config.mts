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
    ssr: 'src/main.ts',
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node26',
    sourcemap: true,
    rolldownOptions: {
      output: {
        format: 'cjs',
        entryFileNames: 'main.cjs',
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
