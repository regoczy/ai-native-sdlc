import { createPrivateKey } from 'node:crypto';
import { z } from 'zod';
import { repositoryNameSchema } from '@ai-native-sdlc/contracts';
import { SafeMessageError } from '../http/logger';

const DEFAULT_COLLECT_INTERVAL_MINUTES = 60;

/**
 * The longest interval that a timer of Node.js can wait, about 24 days.
 *
 * @remarks
 * A timer with a delay above 2^31 - 1 milliseconds fires after 1 millisecond
 * instead, so a longer interval would start runs without a pause.
 */
const MAX_COLLECT_INTERVAL_MINUTES = Math.floor((2 ** 31 - 1) / 60_000);

/**
 * The shortest session secret, in bytes: a key for HS256 has at least the 256
 * bits of the hash (RFC 7518, section 3.2).
 */
const MIN_SESSION_SECRET_BYTES = 32;

/**
 * The session secret of `.env.example`.
 *
 * @remarks
 * It is public, so anyone could sign a maintainer session with it. It is
 * accepted only with `APP_ENV=development` and a `PUBLIC_BASE_URL` on a
 * {@link LOOPBACK_HOSTS | loopback host}, and with it the API listens only on
 * the loopback interface ({@link listenHost}).
 */
const DEVELOPMENT_SESSION_SECRET =
  'development-only-session-secret-not-for-production';

/** The host names of a `PUBLIC_BASE_URL` that is reachable only from the own machine. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
]);

/**
 * The address the API listens on when it uses the public session secret: the
 * loopback interface of IPv4.
 */
const LOOPBACK_ADDRESS = '127.0.0.1';

/**
 * Gives the address the HTTP server of the API listens on.
 *
 * @remarks
 * With the public session secret of `.env.example`, which only a development
 * instance on a loopback host accepts (see {@link parseConfig}), the server
 * listens only on the loopback interface, so that no other machine can reach
 * an instance that accepts sessions signed with a public key. Otherwise it
 * listens on every interface.
 *
 * @param config - The configuration of the API.
 * @returns `127.0.0.1`, or `undefined` for every interface.
 */
export function listenHost(
  config: Pick<AppConfig, 'signIn'>,
): string | undefined {
  return config.signIn.sessionSecret === DEVELOPMENT_SESSION_SECRET
    ? LOOPBACK_ADDRESS
    : undefined;
}

/** Whether a URL is valid and its host is a {@link LOOPBACK_HOSTS | loopback host}. */
function isLoopbackUrl(value: string | undefined): boolean {
  return (
    value !== undefined &&
    URL.canParse(value) &&
    LOOPBACK_HOSTS.has(new URL(value).hostname)
  );
}

function urlWithProtocol(protocols: readonly string[], message: string) {
  return z.string().refine((value) => {
    if (!URL.canParse(value)) {
      return false;
    }
    return protocols.includes(new URL(value).protocol);
  }, message);
}

/** A numeric GitHub ID: a positive whole number. */
const githubIdSchema = z
  .string()
  .regex(/^[1-9][0-9]*$/, 'must be a positive whole number')
  .transform(Number)
  .refine(Number.isSafeInteger, 'must be a positive whole number');

/** One or more numeric GitHub IDs, separated by commas. */
const githubIdListSchema = z
  .string()
  .transform((value) => value.split(',').map((id) => id.trim()))
  .refine(
    (ids) => ids.every((id) => githubIdSchema.safeParse(id).success),
    'must be positive whole numbers, separated by commas',
  )
  .transform((ids) => ids.map(Number));

/** A credential that GitHub issued. A space or a line break is a copy error. */
const githubCredentialSchema = z
  .string()
  .regex(/^\S+$/, 'must not contain whitespace');

/** The file name of a workflow in `.github/workflows/`, for example `ci.yml`. */
const workflowFileSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9._-]+\.ya?ml$/,
    'must be the file name of a workflow, for example ci.yml',
  );

/**
 * Restores the line breaks of a PEM key that was written on one line with
 * `\n` escapes, as an `.env` file often holds it.
 */
function unescapeLineBreaks(value: string): string {
  return value.replaceAll('\\n', '\n');
}

function isPrivateKey(pem: string): boolean {
  try {
    createPrivateKey(pem);
    return true;
  } catch {
    // The error of `createPrivateKey` is not passed on: it is not needed, and
    // the message of the schema names only the rule.
    return false;
  }
}

const privateKeySchema = z
  .string()
  .transform(unescapeLineBreaks)
  .refine(isPrivateKey, 'must be a private key in PEM format');

const envSchema = z.object({
  APP_ENV: z.enum(['development', 'production'], {
    error: 'must be "development" or "production"',
  }),
  DATABASE_URL: urlWithProtocol(
    ['postgres:', 'postgresql:'],
    'must be a postgres:// or postgresql:// URL',
  ),
  PRODUCT_NAME: z.string().trim().min(1, 'must not be empty'),
  GITHUB_REPOSITORY: repositoryNameSchema,
  PUBLIC_BASE_URL: urlWithProtocol(
    ['http:', 'https:'],
    'must be an http:// or https:// URL',
  ),
  COLLECT_INTERVAL_MINUTES: z
    .string()
    .regex(/^[1-9][0-9]*$/, 'must be a positive whole number of minutes')
    .transform(Number)
    .refine(
      (value) => value <= MAX_COLLECT_INTERVAL_MINUTES,
      `must be at most ${MAX_COLLECT_INTERVAL_MINUTES} minutes`,
    )
    .optional()
    .transform((value) => value ?? DEFAULT_COLLECT_INTERVAL_MINUTES),
  COLLECTOR_ENABLED: z
    .enum(['true', 'false'], { error: 'must be "true" or "false"' })
    .transform((value) => value === 'true'),
  SESSION_SECRET: z
    .string()
    .refine(
      (value) => Buffer.byteLength(value) >= MIN_SESSION_SECRET_BYTES,
      `must be at least ${MIN_SESSION_SECRET_BYTES} bytes long`,
    ),
  MAINTAINER_GITHUB_USER_IDS: githubIdListSchema,
  GITHUB_OAUTH_CLIENT_ID: githubCredentialSchema,
  GITHUB_OAUTH_CLIENT_SECRET: githubCredentialSchema,
});

/** The variables that are required only when `COLLECTOR_ENABLED=true`. */
const collectorEnvSchema = z.object({
  GITHUB_APP_ID: githubIdSchema,
  GITHUB_APP_INSTALLATION_ID: githubIdSchema,
  GITHUB_APP_PRIVATE_KEY: privateKeySchema,
  AGENT_ACCOUNT_ID: githubIdSchema,
  AI_REVIEWER_ACCOUNT_ID: githubIdSchema,
  DEPLOY_WORKFLOW_FILE: workflowFileSchema,
  CI_WORKFLOW_FILE: workflowFileSchema,
});

/**
 * The settings of the collector (research.md R13, contracts/repository-conventions.md).
 *
 * @remarks
 * `enabled: false` carries no settings: the collector then needs no GitHub
 * credentials, and the collector variables are not read.
 */
export type CollectorConfig =
  | { readonly enabled: false }
  | {
      readonly enabled: true;
      /** The ID of the read-only GitHub App that collects the data. */
      readonly githubAppId: number;
      /** The ID of the installation of that App on the tracked repository. */
      readonly githubAppInstallationId: number;
      /** The private key of the App in PEM format, with real line breaks. */
      readonly githubAppPrivateKey: string;
      /** The numeric account ID of the coding agent. */
      readonly agentAccountId: number;
      /** The numeric account ID of the AI reviewer. */
      readonly aiReviewerAccountId: number;
      /** The file name of the production deploy workflow. */
      readonly deployWorkflowFile: string;
      /** The file name of the CI workflow. */
      readonly ciWorkflowFile: string;
    };

/** The settings of the maintainer sign-in (research.md R1). */
export interface SignInConfig {
  /** The key that signs the session cookie with HS256. */
  readonly sessionSecret: string;
  /** The numeric GitHub user IDs that may sign in as maintainer. */
  readonly maintainerGithubUserIds: readonly number[];
  /** The client ID of the GitHub OAuth App. */
  readonly githubOauthClientId: string;
  /** The client secret of the GitHub OAuth App. */
  readonly githubOauthClientSecret: string;
}

/** The environment configuration of the API, validated (research.md R6). */
export interface AppConfig {
  readonly appEnv: 'development' | 'production';
  readonly databaseUrl: string;
  readonly productName: string;
  readonly githubRepository: string;
  readonly publicBaseUrl: string;
  readonly collectIntervalMinutes: number;
  readonly collector: CollectorConfig;
  readonly signIn: SignInConfig;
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
 * variable counts as missing. The collector variables are required, and
 * validated, only when `COLLECTOR_ENABLED=true`; otherwise they are ignored.
 * The variables of the sign-in are always required. The public session secret
 * of `.env.example` is refused with `APP_ENV=production`, and also when the
 * host of `PUBLIC_BASE_URL` is not a loopback host.
 *
 * @param env - The environment, usually `process.env`.
 * @returns The typed configuration.
 * @throws {@link ConfigError} naming every invalid variable and the rule it
 * breaks, never the value, because a value such as `DATABASE_URL` or
 * `SESSION_SECRET` can hold a credential (FR-023).
 */
export function parseConfig(
  env: Readonly<Record<string, string | undefined>>,
): AppConfig {
  // A required variable that is missing gets the same message as one that is
  // empty, so the schemas see an empty variable as a missing one.
  const present = Object.fromEntries(
    [
      ...Object.keys(envSchema.shape),
      ...Object.keys(collectorEnvSchema.shape),
    ].map((name) => [name, env[name] === '' ? undefined : env[name]]),
  );
  const result = envSchema.safeParse(present);
  const collectorResult =
    present['COLLECTOR_ENABLED'] === 'true'
      ? collectorEnvSchema.safeParse(present)
      : undefined;
  const usesPublicSecret =
    present['SESSION_SECRET'] === DEVELOPMENT_SESSION_SECRET &&
    (present['APP_ENV'] === 'production' ||
      !isLoopbackUrl(present['PUBLIC_BASE_URL']));
  const issues = [
    ...(result.error?.issues ?? []),
    ...(collectorResult?.error?.issues ?? []),
  ];
  if (
    !result.success ||
    collectorResult?.success === false ||
    usesPublicSecret
  ) {
    // Only the variable name and the message of the schema; the issue's input
    // is not reported by Zod and is not read here.
    const problems = issues.map((issue) => {
      const name = String(issue.path[0]);
      const message =
        present[name] === undefined ? 'is required' : issue.message;
      return `${name} ${message}`;
    });
    if (usesPublicSecret) {
      problems.push(
        'SESSION_SECRET must not be the value of .env.example in production or when PUBLIC_BASE_URL is not on a loopback host',
      );
    }
    throw new ConfigError(`Invalid configuration: ${problems.join('; ')}`);
  }
  const values = result.data;
  const collectorValues = collectorResult?.data;
  return {
    appEnv: values.APP_ENV,
    databaseUrl: values.DATABASE_URL,
    productName: values.PRODUCT_NAME,
    githubRepository: values.GITHUB_REPOSITORY,
    publicBaseUrl: values.PUBLIC_BASE_URL,
    collectIntervalMinutes: values.COLLECT_INTERVAL_MINUTES,
    collector: collectorValues
      ? {
          enabled: true,
          githubAppId: collectorValues.GITHUB_APP_ID,
          githubAppInstallationId: collectorValues.GITHUB_APP_INSTALLATION_ID,
          githubAppPrivateKey: collectorValues.GITHUB_APP_PRIVATE_KEY,
          agentAccountId: collectorValues.AGENT_ACCOUNT_ID,
          aiReviewerAccountId: collectorValues.AI_REVIEWER_ACCOUNT_ID,
          deployWorkflowFile: collectorValues.DEPLOY_WORKFLOW_FILE,
          ciWorkflowFile: collectorValues.CI_WORKFLOW_FILE,
        }
      : { enabled: false },
    signIn: {
      sessionSecret: values.SESSION_SECRET,
      maintainerGithubUserIds: values.MAINTAINER_GITHUB_USER_IDS,
      githubOauthClientId: values.GITHUB_OAUTH_CLIENT_ID,
      githubOauthClientSecret: values.GITHUB_OAUTH_CLIENT_SECRET,
    },
  };
}
