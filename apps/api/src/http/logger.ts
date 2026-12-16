import { ConsoleLogger } from '@nestjs/common';

/**
 * Keys masked wherever they appear in a structured log value.
 *
 * @remarks
 * A second line of defense: no code of the API logs a request, its headers,
 * or the environment (research.md R20, FR-023). If an object that holds them
 * reaches the logger anyway, these properties are replaced.
 */
export const REDACTED_LOG_KEYS: readonly string[] = [
  'headers',
  'rawHeaders',
  'authorization',
  'cookie',
  'set-cookie',
  'env',
];

/**
 * Creates the logger of the API: one JSON object per line.
 *
 * @remarks
 * A record holds the level, the process ID, the timestamp, the context, the
 * message, and, for an error, its stack. Request headers and environment
 * values are never logged (research.md R20); see {@link REDACTED_LOG_KEYS}.
 *
 * @returns A logger to pass to `NestFactory.create`.
 */
export function createLogger(): ConsoleLogger {
  return new ConsoleLogger({
    json: true,
    colors: false,
    redact: [...REDACTED_LOG_KEYS],
  });
}

/**
 * An error whose message the API writes itself and which never holds a
 * credential.
 *
 * @remarks
 * {@link toLoggableError} keeps the message of such an error. The message must
 * name what failed without any value that comes from the environment, a
 * request, or an upstream system (FR-023).
 */
export class SafeMessageError extends Error {}

/** What may be logged of an error: never a message the API did not write. */
export interface LoggableError {
  /**
   * The class and machine-readable code of the error and of each of its
   * causes, and the message of each {@link SafeMessageError} among them.
   */
  readonly summary: string;
  /** The stack frames, without the message lines at the top of the stack. */
  readonly stack: string | undefined;
}

/** A code such as `ECONNREFUSED` (Node.js) or `28P01` (PostgreSQL). */
const ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,32}$/;

/** The most errors of a `cause` chain that a summary describes. */
const MAX_CHAIN_LENGTH = 5;

/**
 * Reduces an error to the parts that are safe to log.
 *
 * @remarks
 * The message of an error the API did not write itself can hold a credential,
 * such as a connection URL with its password, or an upstream response body.
 * Logs must not contain credentials (FR-023), so the message is dropped, also
 * from the top of the stack, unless the error is a {@link SafeMessageError}.
 * What remains locates the failure: the class and the code of the error and of
 * each error of its `cause` chain, then the stack frames of the error itself.
 * A wrapper such as `MigrationError` therefore keeps the name of the failed
 * migration and the code of the database error behind it.
 *
 * @param error - Any thrown value.
 * @returns The summary and the stack frames of the error.
 */
export function toLoggableError(error: unknown): LoggableError {
  const links: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== undefined && !seen.has(current)) {
    if (links.length === MAX_CHAIN_LENGTH) {
      links.push('...');
      break;
    }
    seen.add(current);
    links.push(describeLink(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  const frames =
    error instanceof Error
      ? (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line))
      : [];
  return {
    summary: links.join('; caused by '),
    stack: frames.length === 0 ? undefined : frames.join('\n'),
  };
}

/** Describes one error of a `cause` chain for {@link toLoggableError}. */
function describeLink(error: unknown): string {
  if (!(error instanceof Error)) {
    return `a thrown ${typeof error}`;
  }
  if (error instanceof SafeMessageError) {
    return `${error.name}: ${error.message}`;
  }
  const code: unknown = (error as { code?: unknown }).code;
  return typeof code === 'string' && ERROR_CODE_PATTERN.test(code)
    ? `${error.name} (code ${code})`
    : error.name;
}
