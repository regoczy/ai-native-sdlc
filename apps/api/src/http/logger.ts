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

/** What may be logged of an error: never its message. */
export interface LoggableError {
  /** The class of the error and its machine-readable code, if it has one. */
  readonly summary: string;
  /** The stack frames, without the message lines at the top of the stack. */
  readonly stack: string | undefined;
}

/** A code such as `ECONNREFUSED` (Node.js) or `28P01` (PostgreSQL). */
const ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,32}$/;

/**
 * Reduces an error to the parts that are safe to log.
 *
 * @remarks
 * The message of an error the API did not write itself can hold a credential,
 * such as a connection URL with its password, or an upstream response body.
 * Logs must not contain credentials (FR-023), so the message is dropped, also
 * from the top of the stack. What remains locates the failure: the class of
 * the error, its code, and the stack frames.
 *
 * @param error - Any thrown value.
 * @returns The summary and the stack frames of the error.
 */
export function toLoggableError(error: unknown): LoggableError {
  if (!(error instanceof Error)) {
    return { summary: `a thrown ${typeof error}`, stack: undefined };
  }
  const code: unknown = (error as { code?: unknown }).code;
  const summary =
    typeof code === 'string' && ERROR_CODE_PATTERN.test(code)
      ? `${error.name} (code ${code})`
      : error.name;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line));
  return {
    summary,
    stack: frames.length === 0 ? undefined : frames.join('\n'),
  };
}
