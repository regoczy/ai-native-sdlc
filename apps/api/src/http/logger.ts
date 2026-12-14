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
