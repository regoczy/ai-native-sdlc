import { builtinModules } from 'node:module';
import nx from '@nx/eslint-plugin';
import angular from 'angular-eslint';

const webTs = ['apps/web/**/*.ts'];
const webHtml = ['apps/web/**/*.html'];

// The project boundaries: which project may import which.
const moduleBoundaries = {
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
};

// The files of apps/api that the seed tool may import (tasks.md T022), as
// `allow` entries of the boundary rule: the exact import path from
// tools/seed/src.
const seedApiImport = (file) =>
  `^\\.\\./\\.\\./\\.\\./apps/api/src/db/${file}$`;

// Value imports from the indexes of the libraries, which bundle Zod (TODO-6).
// A type import is erased and stays allowed.
const indexValueImports = [
  {
    name: '@ai-native-sdlc/contracts',
    allowTypeImports: true,
    message:
      'Import values from @ai-native-sdlc/contracts/without-zod, so that the page does not bundle Zod.',
  },
  {
    name: '@ai-native-sdlc/metrics',
    allowTypeImports: true,
    message:
      'Import values from @ai-native-sdlc/metrics/definitions, so that the page does not bundle Zod.',
  },
];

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
      '@nx/enforce-module-boundaries': ['error', moduleBoundaries],
    },
  },
  {
    // The seed loader writes the tables of apps/api and may import their
    // types (tasks.md T022). The boundary rule allows a path but cannot tell a
    // type import from a runtime import, so a second rule permits type
    // imports only.
    files: ['tools/seed/**/*.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        { ...moduleBoundaries, allow: [seedApiImport('tables')] },
      ],
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: 'apps/api/src/db/tables$',
              allowTypeImports: true,
              message:
                'The seed tool may import the table types of apps/api only as a type import (tasks.md T022).',
            },
          ],
        },
      ],
    },
  },
  {
    // The integration tests of the seed loader create their database with the
    // test database helper of apps/api, which applies its migrations (tasks.md
    // T022).
    files: ['tools/seed/**/*.integration.spec.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          ...moduleBoundaries,
          allow: [seedApiImport('tables'), seedApiImport('testing')],
        },
      ],
    },
  },
  {
    // The Fixes-change check reads the description with the parser of the
    // collector, so that the check and the collector match the same lines
    // (tasks.md T114, contracts/repository-conventions.md). The import path is
    // exact, from tools/repo-ci/src/check-fixes-change.
    files: ['tools/repo-ci/src/check-fixes-change/**/*.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          ...moduleBoundaries,
          allow: [
            '^\\.\\./\\.\\./\\.\\./\\.\\./apps/api/src/collector/parsers/description\\.parser$',
          ],
        },
      ],
    },
  },
  {
    // The end-to-end tests compare the page with the hand-calculated values of
    // the golden dataset (tasks.md T045 to T048 and T065 to T071), and import
    // them from tools/seed. The import paths are exact, from apps/web-e2e/src.
    files: ['apps/web-e2e/src/**/*.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          ...moduleBoundaries,
          allow: [
            '^\\.\\./\\.\\./\\.\\./tools/seed/golden/expected-delivery$',
            '^\\.\\./\\.\\./\\.\\./tools/seed/golden/expected-ai-workflow$',
          ],
        },
      ],
    },
  },
  {
    // The page and the metric definitions it loads must not bundle Zod
    // (TODO-6). They import values from the libraries only through the
    // entry points without Zod; a type import from an index is erased and
    // stays allowed.
    files: ['apps/web/src/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: indexValueImports },
      ],
    },
  },
  {
    // The same for the modules that @ai-native-sdlc/metrics/definitions
    // reaches, the entry point included. They also must not import
    // lib/dashboard.ts, which builds the response with the schemas and is
    // not loaded by the page.
    files: ['libs/metrics/src/lib/**/*.ts', 'libs/metrics/src/definitions.ts'],
    ignores: ['**/*.spec.ts', 'libs/metrics/src/lib/dashboard.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: indexValueImports,
          patterns: [
            {
              regex: '(^|/)dashboard$',
              allowTypeImports: true,
              message:
                'lib/dashboard.ts uses the Zod schemas; the metric definitions must not import its values.',
            },
          ],
        },
      ],
    },
  },
  {
    // The entry point without Zod and the module behind it must stay free of
    // Zod (TODO-6): window-and-status.ts imports nothing, and without-zod.ts
    // only that module.
    files: ['libs/contracts/src/lib/dashboard/window-and-status.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '.*',
              message:
                'window-and-status.ts imports nothing, so that @ai-native-sdlc/contracts/without-zod stays free of Zod.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['libs/contracts/src/without-zod.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\./lib/dashboard/window-and-status$)',
              message:
                'The entry point without Zod exports only lib/dashboard/window-and-status.',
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
