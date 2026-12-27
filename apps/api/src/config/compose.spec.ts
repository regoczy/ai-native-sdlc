import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from './config';

/** The production stack, which runs the API (research.md R20). */
const COMPOSE_FILE = readFileSync(
  new URL('../../../../deploy/compose.yml', import.meta.url),
  'utf8',
);

/** The names of the environment variables that {@link parseConfig} reads. */
function variablesOfTheConfig(): string[] {
  const names = new Set<string>();
  const env = new Proxy<Record<string, string | undefined>>(
    {},
    {
      get: (_target, name) => {
        names.add(String(name));
        return undefined;
      },
    },
  );
  // An empty environment is refused, after every variable was read.
  expect(() => parseConfig(env)).toThrow(ConfigError);
  return [...names];
}

/** The text of one service in the Compose file. */
function service(name: string): string {
  const text = new RegExp(`^ {2}${name}:\\n((?: {4}.*\\n|\\n)+)`, 'm').exec(
    COMPOSE_FILE,
  )?.[1];
  if (text === undefined) {
    throw new Error(`deploy/compose.yml has no service ${name}.`);
  }
  return text;
}

/** The names under `environment` of one service in the Compose file. */
function variablesOfTheService(name: string): string[] {
  return [...service(name).matchAll(/^ {6}([A-Z][A-Z0-9_]*):/gm)].map((match) =>
    String(match[1]),
  );
}

/**
 * The path rule of the router with the rate limit, as a regular expression.
 *
 * @remarks
 * Traefik writes the flag for ignored case into the expression, and Compose
 * writes a dollar sign as two.
 */
function rateLimitedPath(): RegExp {
  const rule = /PathRegexp\(`\(\?i\)([^`]+)`\)/.exec(COMPOSE_FILE)?.[1];
  if (rule === undefined) {
    throw new Error('deploy/compose.yml has no path rule for the rate limit.');
  }
  return new RegExp(rule.replaceAll('$$', '$'), 'i');
}

describe('deploy/compose.yml', () => {
  it('gives the application every variable that its configuration reads', () => {
    const names = variablesOfTheConfig();

    expect(names).toContain('SESSION_SECRET');
    expect(variablesOfTheService('app')).toEqual(expect.arrayContaining(names));
  });

  it('gives the database only its own variables', () => {
    expect(variablesOfTheService('db')).toEqual([
      'POSTGRES_USER',
      'POSTGRES_PASSWORD',
      'POSTGRES_DB',
    ]);
  });

  it.each([
    '/api/auth/login',
    '/api/auth/callback',
    '/api/auth/session',
    '/api/auth/logout',
    '/api/admin/collection-runs',
    '/api/admin/audit-records',
    // The routes of the API ignore case and a slash at the end.
    '/API/Auth/login',
    '/api/ADMIN/collection-runs/',
    '/api/auth',
  ])('limits the rate of %s', (path) => {
    expect(rateLimitedPath().test(path)).toBe(true);
  });

  it.each([
    '/',
    '/admin',
    '/api/health',
    '/api/v1/dashboard',
    '/api/authors',
    '/api/v1/auth/login',
  ])('does not limit the rate of %s', (path) => {
    expect(rateLimitedPath().test(path)).toBe(false);
  });
});
