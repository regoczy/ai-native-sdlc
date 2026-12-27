import {
  type DeploymentRecord,
  repositoryNameSchema,
} from '@ai-native-sdlc/contracts';
import { z } from 'zod';
import {
  DEPLOYMENT_RECORD_ENVIRONMENT_VARIABLES,
  InvalidDeploymentRecordError,
  parseIncidentReference,
} from './deployment-record';

/**
 * Names of the environment variables the deploy input check reads.
 *
 * @remarks
 * `DEPLOY_TYPE` and `DEPLOY_RESOLVES_INCIDENT` are the `workflow_dispatch`
 * inputs `type` and `resolves-incident`, under the same names as for the
 * deployment record command, so that both commands read the same input.
 * GitHub Actions sets `GITHUB_RUN_ATTEMPT`, `GITHUB_REPOSITORY`, and
 * `GITHUB_API_URL` for every run. The deploy workflow passes its token in
 * `GITHUB_TOKEN`; the check only reads one issue, so the token needs no
 * permission but `issues: read`. The token is read only for an unplanned
 * deployment.
 */
export const DEPLOY_INPUT_ENVIRONMENT_VARIABLES = {
  type: DEPLOYMENT_RECORD_ENVIRONMENT_VARIABLES.type,
  resolvesIncident: DEPLOYMENT_RECORD_ENVIRONMENT_VARIABLES.resolvesIncident,
  runAttempt: 'GITHUB_RUN_ATTEMPT',
  repository: 'GITHUB_REPOSITORY',
  apiUrl: 'GITHUB_API_URL',
  token: 'GITHUB_TOKEN',
} as const;

/**
 * The label that makes an issue an incident; exact and case-sensitive
 * (specs/001-delivery-metrics/contracts/repository-conventions.md, "Incident").
 */
export const INCIDENT_LABEL = 'incident';

/**
 * The associations with the repository whose labelled issue is an incident
 * (specs/001-delivery-metrics/contracts/repository-conventions.md, "Incident").
 */
const INCIDENT_AUTHOR_ASSOCIATIONS: ReadonlySet<string> = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);

/** The time limit of the request to GitHub in milliseconds. */
const DEFAULT_TIME_LIMIT_MS = 10_000;

/** The values of the `type` input. */
const DEPLOYMENT_TYPES = [
  'planned',
  'unplanned',
] as const satisfies readonly DeploymentRecord['type'][];

/** The answers of GitHub for an issue that the tracked repository does not have. */
const NOT_AN_ISSUE_STATUSES: readonly number[] = [301, 404, 410];

/**
 * The fields of an issue that GitHub returns and that the check reads.
 *
 * @remarks
 * GitHub returns a pull request as an issue too; it then has the field
 * `pull_request`.
 */
const issueSchema = z.object({
  state: z.string(),
  labels: z.array(
    z.union([z.string(), z.object({ name: z.string().nullish() })]),
  ),
  pull_request: z.unknown().optional(),
  author_association: z.string().nullish(),
});

/**
 * Error for deploy inputs that the check refuses.
 *
 * @remarks
 * The message names the environment variable or the rule, never the value of
 * an input.
 */
export class InvalidDeployInputsError extends Error {
  /** Creates the error with a message that names the failed rule. */
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDeployInputsError';
  }
}

/** The inputs of a deploy run that passed the check. */
export type ValidDeployInputs =
  | { type: 'planned'; resolvesIncident: null }
  | { type: 'unplanned'; resolvesIncident: number };

/**
 * Checks the inputs of a deploy run before the job that waits for approval.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/deployment-record.md,
 * "Obligations of the deploy workflow", 2. The check fails for a run attempt
 * greater than 1, for a `type` other than `planned` or `unplanned`, for a
 * `resolves-incident` that is not empty and not of the form `#<issue>`, for a
 * planned deployment with a reference, and for an unplanned deployment
 * without a reference or whose reference does not name an open incident of the
 * repository: an open issue labelled `incident` whose author is an owner, a
 * member, or a collaborator of the repository. A pull request is not an issue,
 * and an issue that was transferred to another repository, deleted, or that
 * does not exist is not an issue of the repository. Only an unplanned
 * deployment with a reference sends a request to GitHub.
 *
 * @param options - `environment`: the environment variables, see
 *   {@link DEPLOY_INPUT_ENVIRONMENT_VARIABLES}; `fetch`: the function of the
 *   request to GitHub, the global one by default; `timeLimitMs`: the time
 *   limit of the request, 10 seconds by default.
 * @returns The type and the incident of the deployment.
 * @throws {@link InvalidDeployInputsError} If an input breaks a rule, or a
 *   variable that the check needs is not set or malformed.
 * @throws Error If the request to GitHub fails or GitHub answers with an
 *   unexpected status or body.
 */
export async function validateDeployInputs(options: {
  environment: Readonly<Record<string, string | undefined>>;
  fetch?: typeof fetch;
  timeLimitMs?: number;
}): Promise<ValidDeployInputs> {
  const { environment } = options;
  const names = DEPLOY_INPUT_ENVIRONMENT_VARIABLES;

  if (readRunAttempt(environment) > 1) {
    throw new InvalidDeployInputsError(
      `${names.runAttempt} is greater than 1. A deployment is not re-run: start a new run of the deploy workflow.`,
    );
  }
  const type = readType(environment);
  const resolvesIncident = readIncidentReference(environment);

  if (type === 'planned') {
    if (resolvesIncident !== null) {
      throw new InvalidDeployInputsError(
        `A planned deployment resolves no incident: ${names.resolvesIncident} must be empty.`,
      );
    }
    return { type, resolvesIncident };
  }

  if (resolvesIncident === null) {
    throw new InvalidDeployInputsError(
      `An unplanned deployment needs ${names.resolvesIncident}: a reference such as #142 to an open incident.`,
    );
  }
  const isOpenIncident = await readIsOpenIncident(
    resolvesIncident,
    environment,
    options.fetch ?? fetch,
    options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS,
  );
  if (!isOpenIncident) {
    throw new InvalidDeployInputsError(
      `${names.resolvesIncident} does not name an open incident of the repository: an open issue labelled ${INCIDENT_LABEL} whose author is an owner, a member, or a collaborator of the repository.`,
    );
  }
  return { type, resolvesIncident };
}

/**
 * Reads the run attempt.
 *
 * @throws {@link InvalidDeployInputsError} If it is not set, or not a whole
 *   number of at least 1.
 */
function readRunAttempt(
  environment: Readonly<Record<string, string | undefined>>,
): number {
  const name = DEPLOY_INPUT_ENVIRONMENT_VARIABLES.runAttempt;
  const value = readRequired(environment, name);
  const attempt = /^[0-9]+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(attempt) || attempt < 1) {
    throw new InvalidDeployInputsError(
      `${name} must be a whole number of at least 1.`,
    );
  }
  return attempt;
}

/**
 * Reads the type of the deployment.
 *
 * @throws {@link InvalidDeployInputsError} If it is not set, or is neither
 *   `planned` nor `unplanned`.
 */
function readType(
  environment: Readonly<Record<string, string | undefined>>,
): DeploymentRecord['type'] {
  const name = DEPLOY_INPUT_ENVIRONMENT_VARIABLES.type;
  const value = readRequired(environment, name);
  const type = DEPLOYMENT_TYPES.find((candidate) => candidate === value);
  if (type === undefined) {
    throw new InvalidDeployInputsError(
      `${name} must be ${DEPLOYMENT_TYPES.join(' or ')}.`,
    );
  }
  return type;
}

/**
 * Reads the incident reference with the rule of the deployment record
 * command, so that both commands accept the same input.
 *
 * @throws {@link InvalidDeployInputsError} If it is not empty and not of the
 *   form `#<issue>`.
 */
function readIncidentReference(
  environment: Readonly<Record<string, string | undefined>>,
): number | null {
  try {
    return parseIncidentReference(
      environment[DEPLOY_INPUT_ENVIRONMENT_VARIABLES.resolvesIncident],
    );
  } catch (error) {
    if (error instanceof InvalidDeploymentRecordError) {
      throw new InvalidDeployInputsError(error.message);
    }
    throw error;
  }
}

/**
 * Asks GitHub whether an issue of the repository is an open incident: open,
 * labelled `incident`, and opened by an owner, a member, or a collaborator.
 *
 * @remarks
 * GitHub gives the association that the author has when the issue is read. It
 * is compared only, never stored or printed.
 *
 * A redirect is not followed: GitHub answers `301` for an issue that was
 * transferred to another repository, which is not an issue of this one, and
 * following it would send the token to another URL.
 *
 * @returns Whether the issue is an open incident; false for a pull request
 *   and for an issue that the repository does not have.
 * @throws {@link InvalidDeployInputsError} If the repository, the API URL, or
 *   the token is not set or malformed.
 * @throws Error If the request fails, or GitHub answers with another status
 *   or a body that is not an issue.
 */
async function readIsOpenIncident(
  issueNumber: number,
  environment: Readonly<Record<string, string | undefined>>,
  send: typeof fetch,
  timeLimitMs: number,
): Promise<boolean> {
  const url = issueUrl(issueNumber, environment);
  const token = readRequired(
    environment,
    DEPLOY_INPUT_ENVIRONMENT_VARIABLES.token,
  );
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
      `The request for the incident issue to GitHub failed${reason}.`,
      { cause: error },
    );
  }
  if (NOT_AN_ISSUE_STATUSES.includes(response.status)) {
    return false;
  }
  if (response.status !== 200) {
    throw new Error(
      `GitHub answered the request for the incident issue with status ${response.status}.`,
    );
  }
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = issueSchema.safeParse(body);
  if (!parsed.success) {
    throw new Error(
      'GitHub answered the request for the incident issue with a body that is not an issue.',
    );
  }
  const issue = parsed.data;
  return (
    issue.pull_request == null &&
    issue.state === 'open' &&
    issue.author_association != null &&
    INCIDENT_AUTHOR_ASSOCIATIONS.has(issue.author_association) &&
    issue.labels.some(
      (label) =>
        (typeof label === 'string' ? label : label.name) === INCIDENT_LABEL,
    )
  );
}

/**
 * Builds the API URL of an issue of the repository.
 *
 * @throws {@link InvalidDeployInputsError} If the repository is not of the
 *   form `<owner>/<name>` that `repositoryNameSchema` of `libs/contracts`
 *   defines, or the API URL is not set or not an `https` URL.
 */
function issueUrl(
  issueNumber: number,
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const names = DEPLOY_INPUT_ENVIRONMENT_VARIABLES;
  const repository = readRequired(environment, names.repository);
  if (!repositoryNameSchema.safeParse(repository).success) {
    throw new InvalidDeployInputsError(
      `${names.repository} must be of the form <owner>/<name>.`,
    );
  }
  const apiUrl = readRequired(environment, names.apiUrl);
  if (!URL.canParse(apiUrl) || new URL(apiUrl).protocol !== 'https:') {
    throw new InvalidDeployInputsError(`${names.apiUrl} must be an https URL.`);
  }
  const [owner, name] = repository.split('/');
  return `${apiUrl.replace(/\/+$/, '')}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues/${issueNumber}`;
}

/**
 * Reads an environment variable that must be set.
 *
 * @throws {@link InvalidDeployInputsError} If it is not set or empty.
 */
function readRequired(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = environment[name];
  if (value === undefined || value === '') {
    throw new InvalidDeployInputsError(`${name} is not set.`);
  }
  return value;
}
