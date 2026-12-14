import { builtinModules } from 'node:module';
import nx from '@nx/eslint-plugin';
import angular from 'angular-eslint';

const webTs = ['apps/web/**/*.ts'];
const webHtml = ['apps/web/**/*.html'];

export default [
  ...nx.configs['flat/base'],
  ...nx.configs['flat/typescript'],
  ...nx.configs['flat/javascript'],
  {
    ignores: [
      '**/dist',
      '**/out-tsc',
      '**/coverage',
      '**/tmp',
      '**/.nx',
      '**/.angular',
      '**/playwright-report',
      '**/test-results',
    ],
  },
  // Angular: the recommended rules for components, and the correctness and
  // accessibility rules for templates.
  ...angular.configs.tsRecommended.map((config) => ({
    ...config,
    files: webTs,
  })),
  {
    files: webTs,
    rules: {
      // A component's template is in its own .html file (AGENTS.md, Code conventions).
      '@angular-eslint/component-max-inline-declarations': [
        'error',
        { template: 0 },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'app', style: 'kebab-case' },
      ],
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'app', style: 'camelCase' },
      ],
    },
  },
  ...[
    ...angular.configs.templateRecommended,
    ...angular.configs.templateAccessibility,
  ].map((config) => ({ ...config, files: webHtml })),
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
