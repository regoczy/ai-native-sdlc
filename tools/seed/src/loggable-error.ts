/**
 * An error whose message the seed loader writes itself and which never holds
 * a credential.
 *
 * @remarks
 * {@link describeError} keeps the message of such an error. The message must
 * not contain the value of an environment variable (FR-023).
 */
export class LoadError extends Error {
  override readonly name = 'LoadError';
}

/** A code such as `ECONNREFUSED` (Node.js) or `28P01` (PostgreSQL). */
const ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,32}$/;

/** The most errors of a `cause` chain that a description names. */
const MAX_CHAIN_LENGTH = 5;

/**
 * Describes an error in a form that is safe to print.
 *
 * @remarks
 * The same rule as `toLoggableError` of the API (`apps/api/src/http/logger.ts`):
 * the class and the code of the error and of each error of its `cause` chain,
 * and the message only of a {@link LoadError}. The message of an error of the
 * database driver can hold a credential, such as the connection URL (FR-023).
 * It is a copy because the seed loader may import from the API only types
 * (tasks.md T022).
 *
 * @param error - Any thrown value.
 * @returns One line that names the error and its causes.
 */
export function describeError(error: unknown): string {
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
  return links.join('; caused by ');
}

/** Describes one error of a `cause` chain for {@link describeError}. */
function describeLink(error: unknown): string {
  if (!(error instanceof Error)) {
    return `a thrown ${typeof error}`;
  }
  if (error instanceof LoadError) {
    return `${error.name}: ${error.message}`;
  }
  const code: unknown = (error as { code?: unknown }).code;
  return typeof code === 'string' && ERROR_CODE_PATTERN.test(code)
    ? `${error.name} (code ${code})`
    : error.name;
}
