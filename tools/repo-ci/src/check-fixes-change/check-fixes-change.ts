import { repositoryNameSchema } from '@ai-native-sdlc/contracts';
import { z } from 'zod';
import {
  parseFixesChange,
  prepareDescription,
} from '../../../../apps/api/src/collector/parsers/description.parser';

/**
 * Names of the environment variables the `Fixes-change` check reads.
 *
 * @remarks
 * The CI workflow passes the description, the number of the pull request, the
 * name of the main branch, and its token. GitHub Actions sets
 * `GITHUB_REPOSITORY` and `GITHUB_API_URL` for every run. The check only reads
 * pull requests, so the token needs no permission but `pull-requests: read`.
 */
export const FIXES_CHANGE_ENVIRONMENT_VARIABLES = {
  description: 'PR_DESCRIPTION',
  pullRequest: 'PR_NUMBER',
  mainBranch: 'MAIN_BRANCH',
  repository: 'GITHUB_REPOSITORY',
  apiUrl: 'GITHUB_API_URL',
  token: 'GITHUB_TOKEN',
} as const;

/** The time limit of one request to GitHub in milliseconds. */
const DEFAULT_TIME_LIMIT_MS = 10_000;

/**
 * The answers of GitHub for a number that is no pull request of the
 * repository: an issue, an issue that was transferred or deleted, or no
 * issue at all.
 */
const NOT_A_PULL_REQUEST_STATUSES: readonly number[] = [301, 404, 410];

/** The fields of a pull request that GitHub returns and that the check reads. */
const pullRequestSchema = z.object({
  merged_at: z.string().nullable(),
  base: z.object({ ref: z.string() }),
});

/**
 * Why a `Fixes-change` line names no change
 * (specs/001-delivery-metrics/contracts/repository-conventions.md,
 * "Follow-up fix: `Fixes-change`").
 */
export type FixesChangeProblemReason =
  'self' | 'not_a_pull_request' | 'not_merged' | 'merged_into_other_branch';

/** A `Fixes-change` line that the check refuses. */
export interface FixesChangeProblem {
  /** The number that the line names. */
  readonly number: number;
  /** Why the number names no change. */
  readonly reason: FixesChangeProblemReason;
}

/** The result of the check of one description. */
export interface FixesChangeResult {
  /** The numbers of the `Fixes-change` lines, without duplicates, in order. */
  readonly numbers: readonly number[];
  /** The lines that name no change; empty if the description passes. */
  readonly problems: readonly FixesChangeProblem[];
}

/**
 * Error for an environment variable that the check needs and that is not set
 * or malformed.
 *
 * @remarks
 * The message names the variable, never its value.
 */
export class InvalidFixesChangeEnvironmentError extends Error {
  /** Creates the error with a message that names the variable. */
  constructor(message: string) {
    super(message);
    this.name = 'InvalidFixesChangeEnvironmentError';
  }
}

/**
 * Checks that every `Fixes-change` line of a pull request description names
 * a change.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/repository-conventions.md,
 * "Follow-up fix: `Fixes-change`". The description is prepared and matched
 * with the functions of the collector, so the check reads exactly the lines
 * that the collector reads: HTML comments are removed, and a line with no
 * number or with a number above the largest one the database stores is
 * ignored. A line fails if it names the pull request itself, a number that is
 * no pull request of the repository (an issue among them), a pull request
 * that is not merged, or one that is merged into a branch other than the main
 * branch. Only a number other than that of the pull request itself sends a
 * request to GitHub, one for each number.
 *
 * @param options - `environment`: the environment variables, see
 *   {@link FIXES_CHANGE_ENVIRONMENT_VARIABLES}; `fetch`: the function of the
 *   requests to GitHub, the global one by default; `timeLimitMs`: the time
 *   limit of one request, 10 seconds by default.
 * @returns The numbers of the lines and the lines that name no change.
 * @throws {@link InvalidFixesChangeEnvironmentError} If a variable that the
 *   check needs is not set or malformed.
 * @throws Error If a request to GitHub fails or GitHub answers with an
 *   unexpected status or body.
 */
export async function checkFixesChange(options: {
  environment: Readonly<Record<string, string | undefined>>;
  fetch?: typeof fetch;
  timeLimitMs?: number;
}): Promise<FixesChangeResult> {
  const { environment } = options;
  const names = FIXES_CHANGE_ENVIRONMENT_VARIABLES;
  const pullRequest = readPullRequestNumber(environment);
  const numbers = parseFixesChange(
    prepareDescription(environment[names.description]),
  );

  const problems: FixesChangeProblem[] = [];
  for (const number of numbers) {
    const reason =
      number === pullRequest
        ? 'self'
        : await readProblem(
            number,
            environment,
            options.fetch ?? fetch,
            options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS,
          );
    if (reason !== null) {
      problems.push({ number, reason });
    }
  }
  return { numbers, problems };
}

/**
 * Describes a refused line for the log of the check.
 *
 * @param problem - The refused line.
 * @param mainBranch - The name of the main branch.
 * @returns One sentence that names the number and the rule.
 */
export function describeFixesChangeProblem(
  problem: FixesChangeProblem,
  mainBranch: string,
): string {
  const line = `Fixes-change: #${problem.number}`;
  switch (problem.reason) {
    case 'self':
      return `${line} names this pull request itself.`;
    case 'not_a_pull_request':
      return `${line} names no pull request of the repository: an issue, or a number that the repository does not have.`;
    case 'not_merged':
      return `${line} names a pull request that is not merged.`;
    case 'merged_into_other_branch':
      return `${line} names a pull request that is merged into a branch other than ${mainBranch}. For a task of a batch, name the pull request of the batch.`;
  }
}

/**
 * Reads the number of the pull request.
 *
 * @throws {@link InvalidFixesChangeEnvironmentError} If it is not set, or not
 *   a whole number of at least 1.
 */
function readPullRequestNumber(
  environment: Readonly<Record<string, string | undefined>>,
): number {
  const name = FIXES_CHANGE_ENVIRONMENT_VARIABLES.pullRequest;
  const value = readRequired(environment, name);
  const number = /^[0-9]+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new InvalidFixesChangeEnvironmentError(
      `${name} must be a whole number of at least 1.`,
    );
  }
  return number;
}

/**
 * Asks GitHub whether a number of the repository is a pull request that is
 * merged into the main branch.
 *
 * @remarks
 * A redirect is not followed: GitHub answers `301` for an issue that was
 * transferred to another repository, which is no pull request of this one,
 * and following it would send the token to another URL.
 *
 * @returns The reason why the number names no change, or `null` if it names
 *   one.
 * @throws {@link InvalidFixesChangeEnvironmentError} If the repository, the
 *   API URL, the main branch, or the token is not set or malformed.
 * @throws Error If the request fails, or GitHub answers with another status
 *   or a body that is not a pull request.
 */
async function readProblem(
  number: number,
  environment: Readonly<Record<string, string | undefined>>,
  send: typeof fetch,
  timeLimitMs: number,
): Promise<FixesChangeProblemReason | null> {
  const names = FIXES_CHANGE_ENVIRONMENT_VARIABLES;
  const url = pullRequestUrl(number, environment);
  const mainBranch = readRequired(environment, names.mainBranch);
  const token = readRequired(environment, names.token);
  let response: Response;
  try {
    response = await send(url, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        // GitHub refuses a request without a user agent.
        'user-agent': 'ai-native-sdlc-repo-ci',
        'x-github-api-version': '2022-11-28',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeLimitMs),
    });
  } catch (error) {
    const reason = error instanceof Error ? `: ${error.message}` : '';
    throw new Error(
      `The request for pull request #${number} to GitHub failed${reason}.`,
      { cause: error },
    );
  }
  if (NOT_A_PULL_REQUEST_STATUSES.includes(response.status)) {
    return 'not_a_pull_request';
  }
  if (response.status !== 200) {
    throw new Error(
      `GitHub answered the request for pull request #${number} with status ${response.status}.`,
    );
  }
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = pullRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw new Error(
      `GitHub answered the request for pull request #${number} with a body that is not a pull request.`,
    );
  }
  if (parsed.data.merged_at === null) {
    return 'not_merged';
  }
  return parsed.data.base.ref === mainBranch
    ? null
    : 'merged_into_other_branch';
}

/**
 * Builds the API URL of a pull request of the repository.
 *
 * @throws {@link InvalidFixesChangeEnvironmentError} If the repository is not
 *   of the form `<owner>/<name>` that `repositoryNameSchema` of
 *   `libs/contracts` defines, or the API URL is not set or not an `https`
 *   URL.
 */
function pullRequestUrl(
  number: number,
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const names = FIXES_CHANGE_ENVIRONMENT_VARIABLES;
  const repository = readRequired(environment, names.repository);
  if (!repositoryNameSchema.safeParse(repository).success) {
    throw new InvalidFixesChangeEnvironmentError(
      `${names.repository} must be of the form <owner>/<name>.`,
    );
  }
  const apiUrl = readRequired(environment, names.apiUrl);
  if (!URL.canParse(apiUrl) || new URL(apiUrl).protocol !== 'https:') {
    throw new InvalidFixesChangeEnvironmentError(
      `${names.apiUrl} must be an https URL.`,
    );
  }
  const [owner, name] = repository.split('/');
  return `${apiUrl.replace(/\/+$/, '')}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls/${number}`;
}

/**
 * Reads an environment variable that must be set.
 *
 * @throws {@link InvalidFixesChangeEnvironmentError} If it is not set or
 *   empty.
 */
function readRequired(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = environment[name];
  if (value === undefined || value === '') {
    throw new InvalidFixesChangeEnvironmentError(`${name} is not set.`);
  }
  return value;
}
