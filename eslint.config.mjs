import { builtinModules } from 'node:module';
import nx from '@nx/eslint-plugin';

export default [
  ...nx.configs['flat/base'],
  ...nx.configs['flat/typescript'],
  ...nx.configs['flat/javascript'],
  {
    ignores: ['**/dist', '**/out-tsc', '**/coverage', '**/tmp', '**/.nx'],
  },
  {
    files: ['**/*.ts', '**/*.js', '**/*.cjs', '**/*.mjs'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: [],
          depConstraints: [
            {
              sourceTag: '*',
              onlyDependOnLibsWithTags: ['*'],
            },
            {
              // The single source of every format that crosses a boundary.
              sourceTag: 'type:contracts',
              onlyDependOnLibsWithTags: [],
              allowedExternalImports: ['zod', 'vitest'],
            },
            {
              // Pure calculations: no I/O and no framework dependency.
              sourceTag: 'type:metrics',
              onlyDependOnLibsWithTags: ['type:contracts'],
              allowedExternalImports: ['vitest'],
            },
          ],
        },
      ],
    },
  },
  {
    // libs/metrics has no I/O. The module-boundary rule does not check Node.js
    // built-in modules, so they are forbidden here.
    files: ['libs/metrics/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: builtinModules.map((name) => ({
            name,
            message: 'libs/metrics is pure: no I/O and no Node.js modules.',
          })),
          patterns: [
            {
              group: ['node:*'],
              message: 'libs/metrics is pure: no I/O and no Node.js modules.',
            },
          ],
        },
      ],
    },
  },
];
