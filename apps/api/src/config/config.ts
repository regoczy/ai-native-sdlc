import { z } from 'zod';
import { SafeMessageError } from '../http/logger';

const DEFAULT_COLLECT_INTERVAL_MINUTES = 60;

/**
 * `owner/name`, with the characters GitHub allows in account and repository
 * names.
 */
const GITHUB_REPOSITORY_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/;

function urlWithProtocol(protocols: readonly string[], message: string) {
  return z.string().refine((value) => {
    if (!URL.canParse(value)) {
      return false;
    }
    return protocols.includes(new URL(value).protocol);
  }, message);
}

const envSchema = z.object({
  APP_ENV: z.enum(['development', 'production'], {
    error: 'must be "development" or "production"',
  }),
  DATABASE_URL: urlWithProtocol(
    ['postgres:', 'postgresql:'],
    'must be a postgres:// or postgresql:// URL',
  ),
  PRODUCT_NAME: z.string().trim().min(1, 'must not be empty'),
  GITHUB_REPOSITORY: z
    .string()
    .regex(GITHUB_REPOSITORY_PATTERN, 'must have the form owner/name'),
  PUBLIC_BASE_URL: urlWithProtocol(
    ['http:', 'https:'],
    'must be an http:// or https:// URL',
  ),
  COLLECT_INTERVAL_MINUTES: z
    .string()
    .regex(/^[1-9][0-9]*$/, 'must be a positive whole number of minutes')
    .transform(Number)
    .optional()
    .transform((value) => value ?? DEFAULT_COLLECT_INTERVAL_MINUTES),
  COLLECTOR_ENABLED: z
    .enum(['true', 'false'], { error: 'must be "true" or "false"' })
    .transform((value) => value === 'true'),
});

/** The environment configuration of the API, validated (research.md R6). */
export interface AppConfig {
  readonly appEnv: 'development' | 'production';
  readonly databaseUrl: string;
  readonly productName: string;
  readonly githubRepository: string;
  readonly publicBaseUrl: string;
  readonly collectIntervalMinutes: number;
  readonly collectorEnabled: boolean;
}

/**
 * The environment is invalid.
 *
 * @remarks
 * The message names every invalid variable and the rule it breaks, never the
 * value, so it may be logged.
 */
export class ConfigError extends SafeMessageError {
  override readonly name = 'ConfigError';
}

/**
 * Parses and validates the environment configuration of the API.
 *
 * @remarks
 * It runs once at startup; an invalid value stops the application. An empty
 * variable counts as missing.
 *
 * @param env - The environment, usually `process.env`.
 * @returns The typed configuration.
 * @throws {@link ConfigError} naming every invalid variable and the rule it
 * breaks, never the value, because a value such as `DATABASE_URL` can hold a
 * credential (FR-023).
 */
export function parseConfig(
  env: Readonly<Record<string, string | undefined>>,
): AppConfig {
  // A required variable that is missing gets the same message as one that is
  // empty, so the schema sees an empty variable as a missing one.
  const present = Object.fromEntries(
    Object.keys(envSchema.shape).map((name) => [
      name,
      env[name] === '' ? undefined : env[name],
    ]),
  );
  const result = envSchema.safeParse(present);
  if (!result.success) {
    // Only the variable name and the message of the schema; the issue's input
    // is not reported by Zod and is not read here.
    const problems = result.error.issues.map((issue) => {
      const name = String(issue.path[0]);
      const message =
        present[name] === undefined ? 'is required' : issue.message;
      return `${name} ${message}`;
    });
    throw new ConfigError(`Invalid configuration: ${problems.join('; ')}`);
  }
  const values = result.data;
  return {
    appEnv: values.APP_ENV,
    databaseUrl: values.DATABASE_URL,
    productName: values.PRODUCT_NAME,
    githubRepository: values.GITHUB_REPOSITORY,
    publicBaseUrl: values.PUBLIC_BASE_URL,
    collectIntervalMinutes: values.COLLECT_INTERVAL_MINUTES,
    collectorEnabled: values.COLLECTOR_ENABLED,
  };
}
