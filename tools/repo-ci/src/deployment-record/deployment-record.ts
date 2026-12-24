import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  deploymentRecordSchema,
  type DeploymentRecord,
} from '@ai-native-sdlc/contracts';

/**
 * Names of the environment variables the command reads.
 *
 * @remarks
 * GitHub Actions sets `GITHUB_RUN_NUMBER`, `GITHUB_RUN_ID`, and `GITHUB_SHA`
 * for every run. The deploy workflow passes its `workflow_dispatch` inputs
 * `type` and `resolves-incident` in `DEPLOY_TYPE` and
 * `DEPLOY_RESOLVES_INCIDENT`, because inputs reach a script through
 * environment variables, never through inline expressions
 * (specs/001-delivery-metrics/contracts/deployment-record.md, "Obligations of
 * the deploy workflow", 3).
 */
export const DEPLOYMENT_RECORD_ENVIRONMENT_VARIABLES = {
  runNumber: 'GITHUB_RUN_NUMBER',
  runId: 'GITHUB_RUN_ID',
  sha: 'GITHUB_SHA',
  type: 'DEPLOY_TYPE',
  resolvesIncident: 'DEPLOY_RESOLVES_INCIDENT',
} as const;

/**
 * The file the command writes, relative to the working directory.
 *
 * @remarks
 * The Nx target `repo-ci:deployment-record` runs in the root of the
 * workspace, so this is the path there. The artifact `deployment-record`
 * holds this one file.
 */
export const DEFAULT_DEPLOYMENT_RECORD_OUTPUT =
  'dist/deployment-record/deployment-record.json';

/**
 * Error for a deployment record that the command refuses to write.
 *
 * @remarks
 * The message names the environment variable or the failed rule.
 */
export class InvalidDeploymentRecordError extends Error {
  /** Creates the error with a message that names the failed rules. */
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDeploymentRecordError';
  }
}

/** The values of a deploy run that the record describes. */
export interface DeploymentInputs {
  /** `github.run_number` of the deploy run. */
  runNumber: number;
  /** `github.run_id` of the deploy run. */
  runId: number;
  /** The deployed commit, as GitHub gives it. */
  sha: string;
  /** The `type` input, as given; the schema checks its value. */
  type: string;
  /** The issue number of `resolves-incident`, or null if it is empty. */
  resolvesIncident: number | null;
}

/**
 * Reads the issue number from the input `resolves-incident`.
 *
 * @remarks
 * The input is an issue reference of the form `#<issue>`, for example `#142`
 * (spec 001, "Deployment type"). Whitespace around it is ignored. An empty
 * input is no reference.
 *
 * @param value - The value of the input; `undefined` if it is not set.
 * @returns The issue number, or null for an empty input.
 * @throws {@link InvalidDeploymentRecordError} If the input is not empty and
 *   not of the form `#<issue>`.
 */
export function parseIncidentReference(
  value: string | undefined,
): number | null {
  const reference = (value ?? '').trim();
  if (reference === '') {
    return null;
  }
  const match = /^#([1-9][0-9]*)$/.exec(reference);
  const issue = match ? Number(match[1]) : Number.NaN;
  if (!Number.isSafeInteger(issue)) {
    throw new InvalidDeploymentRecordError(
      `${DEPLOYMENT_RECORD_ENVIRONMENT_VARIABLES.resolvesIncident} must be empty or an issue reference such as #142.`,
    );
  }
  return issue;
}

/**
 * Reads the values of the deploy run from the environment variables.
 *
 * @param environment - The environment variables; the function reads
 *   {@link DEPLOYMENT_RECORD_ENVIRONMENT_VARIABLES}.
 * @returns The values; the schema of the record checks their rules.
 * @throws {@link InvalidDeploymentRecordError} If the run number, the run ID,
 *   the commit, or the type is not set, if the run number or the run ID is not
 *   a whole number, or if the incident reference cannot be read.
 */
export function readDeploymentInputs(
  environment: Readonly<Record<string, string | undefined>>,
): DeploymentInputs {
  const names = DEPLOYMENT_RECORD_ENVIRONMENT_VARIABLES;
  return {
    runNumber: readWholeNumber(environment, names.runNumber),
    runId: readWholeNumber(environment, names.runId),
    sha: readRequired(environment, names.sha),
    type: readRequired(environment, names.type),
    resolvesIncident: parseIncidentReference(
      environment[names.resolvesIncident],
    ),
  };
}

/**
 * Builds the deployment record and validates it.
 *
 * @remarks
 * Field rules: specs/001-delivery-metrics/contracts/deployment-record.md,
 * "Fields". An invalid record is never returned (obligation 5): for example a
 * `type` other than `planned` or `unplanned`, an `unplanned` deployment
 * without an incident, a `planned` one with an incident, or a commit that is
 * not 40 lowercase hexadecimal characters.
 *
 * @param inputs - The values of the deploy run.
 * @param deployedAt - The time at which the deploy step finished.
 * @returns The validated record.
 * @throws {@link InvalidDeploymentRecordError} If the record fails
 *   `deploymentRecordSchema`.
 */
export function buildDeploymentRecord(
  inputs: DeploymentInputs,
  deployedAt: Date,
): DeploymentRecord {
  const parsed = deploymentRecordSchema.safeParse({
    schemaVersion: 1,
    deploymentId: `deploy-${inputs.runNumber}`,
    runNumber: inputs.runNumber,
    runId: inputs.runId,
    sha: inputs.sha,
    type: inputs.type,
    resolvesIncident: inputs.resolvesIncident,
    deployedAt: deployedAt.toISOString(),
  });
  if (!parsed.success) {
    const rules = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new InvalidDeploymentRecordError(
      `The deployment record is invalid: ${rules}`,
    );
  }
  return parsed.data;
}

/**
 * Reads the values of the deploy run, builds the deployment record, and
 * writes it.
 *
 * @remarks
 * Nothing is written when a value is missing or the record is invalid. The
 * record holds only the fields of the schema, so it stays far below the
 * maximum file size of 16 KB.
 *
 * @param options - `output`: the file to write; `environment`: the
 *   environment variables; `deployedAt`: the time at which the deploy step
 *   finished.
 * @returns The written record.
 * @throws {@link InvalidDeploymentRecordError} If a value is missing or the
 *   record is invalid.
 */
export async function runDeploymentRecord(options: {
  output: string;
  environment: Readonly<Record<string, string | undefined>>;
  deployedAt: Date;
}): Promise<DeploymentRecord> {
  const record = buildDeploymentRecord(
    readDeploymentInputs(options.environment),
    options.deployedAt,
  );
  await mkdir(dirname(options.output), { recursive: true });
  await writeFile(
    options.output,
    `${JSON.stringify(record, null, 2)}\n`,
    'utf8',
  );
  return record;
}

/**
 * Reads the command-line options.
 *
 * @remarks
 * `--output=<file>` replaces {@link DEFAULT_DEPLOYMENT_RECORD_OUTPUT}.
 *
 * @param argv - The arguments after the script name.
 * @returns The file to write.
 * @throws Error If an option is unknown or given more than once.
 */
export function parseDeploymentRecordOptions(argv: readonly string[]): {
  output: string;
} {
  const usage = 'Usage: [--output=<file>]';
  let output: string | undefined;
  for (const arg of argv) {
    const match = /^--output=(.+)$/.exec(arg);
    if (!match) {
      throw new Error(`Unknown option "${arg}". ${usage}`);
    }
    if (output !== undefined) {
      throw new Error(`The option --output is given more than once. ${usage}`);
    }
    output = match[1];
  }
  return { output: output ?? DEFAULT_DEPLOYMENT_RECORD_OUTPUT };
}

/**
 * Reads an environment variable that must be set.
 *
 * @throws {@link InvalidDeploymentRecordError} If it is not set or empty.
 */
function readRequired(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = environment[name];
  if (value === undefined || value === '') {
    throw new InvalidDeploymentRecordError(`${name} is not set.`);
  }
  return value;
}

/**
 * Reads an environment variable that must hold a whole number.
 *
 * @remarks
 * The schema of the record checks that the number is at least 1.
 *
 * @throws {@link InvalidDeploymentRecordError} If it is not set, or is not a
 *   whole number that JavaScript holds exactly.
 */
function readWholeNumber(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): number {
  const value = readRequired(environment, name);
  const number = /^[0-9]+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(number)) {
    throw new InvalidDeploymentRecordError(`${name} must be a whole number.`);
  }
  return number;
}
