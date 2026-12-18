import {
  deploymentRecordSchema,
  type DeploymentRecord,
} from '@ai-native-sdlc/contracts';
import type { Insertable, Selectable } from 'kysely';
import { RequestError } from 'octokit';
import { horizonStart } from '../../dashboard/facts.repository';
import type { DeploymentTable } from '../../db/tables';
import { readArtifactEntry } from '../artifact.reader';
import type { GitHubClient } from '../github/github.client';

/** The name of the workflow artifact (contracts/deployment-record.md, "Where it appears"). */
const ARTIFACT_NAME = 'deployment-record';

/** The name of the only file that is read from the artifact. */
const RECORD_FILE = 'deployment-record.json';

/** The largest allowed size of the file: 16 KB. */
const MAX_RECORD_BYTES = 16 * 1024;

/**
 * The largest incident number that the column
 * `deployment.resolves_incident_number` can store.
 */
const MAX_INCIDENT_NUMBER = 2_147_483_647;

/** The largest page GitHub returns. */
const PAGE_SIZE = 100;

/** A row of the table `deployment` as it is read from GitHub. */
export type DeploymentRow = Insertable<DeploymentTable> & {
  readonly deployed_at: Date;
};

/** What the fetch needs to know about a deployment that is already stored. */
export type StoredDeployment = Pick<
  Selectable<DeploymentTable>,
  'run_number' | 'sha' | 'deployed_at' | 'record_status'
>;

/** A deployment that is not stored yet, with its commit set. */
export interface FetchedDeployment {
  /** The row of the table `deployment`. */
  readonly row: DeploymentRow;
  /**
   * The commits that the deployment brought to production for the first time
   * (data-model.md `deployment_commit`); empty for a rollback.
   */
  readonly commitShas: readonly string[];
}

/** The deployments of the collection horizon that the write step has to store. */
export interface FetchedDeployments {
  /** The deployments that are not stored yet, in the order of their deployment time. */
  readonly added: readonly FetchedDeployment[];
  /**
   * The stored deployments whose record was `missing` or `invalid` and is now
   * valid.
   *
   * @remarks
   * Their commit sets are stored already. A deployment whose record is still
   * not valid is not in the list, so its stored row stays as it is.
   */
  readonly repaired: readonly DeploymentRow[];
}

/** The settings of {@link fetchDeployments}. */
export interface FetchDeploymentsOptions {
  /** The client of the tracked repository. */
  readonly client: GitHubClient;
  /** The file name of the deploy workflow (`DEPLOY_WORKFLOW_FILE`). */
  readonly workflowFile: string;
  /**
   * All stored deployments, also those from before the horizon: the latest
   * one is the start of the commit range of the next deployment.
   */
  readonly storedDeployments: readonly StoredDeployment[];
  /** The commits of all stored deployments (data-model.md `deployment_commit`). */
  readonly storedCommitShas: Iterable<string>;
  /** The time the horizon is counted back from. */
  readonly now: Date;
}

/** A workflow run as the list of GitHub returns it. */
type WorkflowRun = Awaited<
  ReturnType<GitHubClient['octokit']['rest']['actions']['listWorkflowRuns']>
>['data']['workflow_runs'][number];

/** The deployment record of a run, or why there is none. */
type RecordResult =
  | { readonly status: 'valid'; readonly record: DeploymentRecord }
  | { readonly status: 'missing' | 'invalid' };

/**
 * Reads the deployments of the collection horizon from GitHub
 * (contracts/deployment-record.md, "Consumer behavior", and research.md R17).
 *
 * @remarks
 * A deployment is a successful run of the deploy workflow. The record is read
 * only for the runs that are not stored with a valid record, and the commit
 * set only for the runs that are not stored at all. A record that is missing
 * or invalid is a result, not an error; any other failed request fails the
 * whole fetch, so that a run never works with a part of the data (FR-020).
 *
 * @param options - The client, the workflow, the stored deployments, and the
 * current time.
 * @returns The new deployments with their commits, and the repaired ones.
 * @throws The `RequestError` of GitHub if a request fails.
 */
export async function fetchDeployments(
  options: FetchDeploymentsOptions,
): Promise<FetchedDeployments> {
  const stored = new Map(
    options.storedDeployments.map((deployment) => [
      deployment.run_number,
      deployment,
    ]),
  );
  const added: DeploymentRow[] = [];
  const repaired: DeploymentRow[] = [];
  for (const run of await listSuccessfulRuns(options)) {
    const known = stored.get(run.run_number);
    if (known?.record_status === 'valid') {
      continue;
    }
    const row = toDeploymentRow(run, await fetchRecord(options.client, run));
    if (!known) {
      added.push(row);
    } else if (row.record_status === 'valid') {
      repaired.push(row);
    }
  }
  return { added: await addCommits(options, added), repaired };
}

/** Lists the successful runs of the deploy workflow that were created in the horizon. */
async function listSuccessfulRuns({
  client: { octokit, repo },
  workflowFile,
  now,
}: FetchDeploymentsOptions): Promise<WorkflowRun[]> {
  const runs = await octokit.paginate(octokit.rest.actions.listWorkflowRuns, {
    ...repo,
    workflow_id: workflowFile,
    status: 'success',
    created: `>=${horizonStart(now).toISOString()}`,
    per_page: PAGE_SIZE,
  });
  // By number: a run that succeeds while the list is read moves the others to
  // a later page, where the last one of a page appears again.
  return [...new Map(runs.map((run) => [run.run_number, run])).values()];
}

/** Downloads and validates the deployment record of a run. */
async function fetchRecord(
  { octokit, repo }: GitHubClient,
  run: WorkflowRun,
): Promise<RecordResult> {
  const { data } = await octokit.rest.actions.listWorkflowRunArtifacts({
    ...repo,
    run_id: Number(run.id),
    name: ARTIFACT_NAME,
  });
  const artifact = data.artifacts.find(({ expired }) => !expired);
  if (!artifact) {
    return { status: 'missing' };
  }
  let archive: Uint8Array;
  try {
    const response = await octokit.rest.actions.downloadArtifact({
      ...repo,
      artifact_id: artifact.id,
      archive_format: 'zip',
    });
    // The types of octokit do not describe the binary body.
    archive = new Uint8Array(response.data as ArrayBuffer);
  } catch (error) {
    // The artifact expired or was deleted after it was listed.
    if (
      error instanceof RequestError &&
      (error.status === 404 || error.status === 410)
    ) {
      return { status: 'missing' };
    }
    throw error;
  }
  const record = parseRecord(archive);
  return record && matchesRun(record, run)
    ? { status: 'valid', record }
    : { status: 'invalid' };
}

/** Reads the record from the archive, or returns `null` if it is not valid. */
function parseRecord(archive: Uint8Array): DeploymentRecord | null {
  const content = readArtifactEntry(archive, RECORD_FILE, MAX_RECORD_BYTES);
  if (!content) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(content));
  } catch {
    return null;
  }
  const { data } = deploymentRecordSchema.safeParse(json);
  return data && (data.resolvesIncident ?? 0) <= MAX_INCIDENT_NUMBER
    ? data
    : null;
}

/** Whether a record describes the run that published it. */
function matchesRun(record: DeploymentRecord, run: WorkflowRun): boolean {
  return (
    record.runNumber === run.run_number &&
    // JSON holds the ID as a number; the types of octokit also allow bigint.
    record.runId === Number(run.id) &&
    record.sha === run.head_sha
  );
}

/** Builds the row of a deployment; without a valid record its time is the last update of the run. */
function toDeploymentRow(
  run: WorkflowRun,
  result: RecordResult,
): DeploymentRow {
  const base = {
    run_number: run.run_number,
    run_id: Number(run.id),
    sha: run.head_sha,
    record_status: result.status,
  };
  return result.status === 'valid'
    ? {
        ...base,
        deployed_at: new Date(result.record.deployedAt),
        type: result.record.type,
        resolves_incident_number: result.record.resolvesIncident,
      }
    : {
        ...base,
        deployed_at: new Date(run.updated_at),
        type: null,
        resolves_incident_number: null,
      };
}

/** Reads the commit sets of the new deployments, in the order of their deployment time. */
async function addCommits(
  { client, storedDeployments, storedCommitShas, now }: FetchDeploymentsOptions,
  rows: readonly DeploymentRow[],
): Promise<FetchedDeployment[]> {
  const added = [...rows].sort(byDeploymentTime);
  const timeline = [...storedDeployments, ...added].sort(byDeploymentTime);
  // After a rollback, the range from the previous deployment contains commits
  // that were in production before. They belong to the earlier deployment.
  const deployed = new Set(storedCommitShas);
  const result: FetchedDeployment[] = [];
  for (const row of added) {
    const previous = timeline
      .filter((deployment) => byDeploymentTime(deployment, row) < 0)
      .at(-1);
    const range = previous
      ? await listCommitsBetween(client, previous.sha, row.sha)
      : await listCommitsSince(client, row.sha, horizonStart(now));
    const commitShas = range.filter((sha) => !deployed.has(sha));
    commitShas.forEach((sha) => deployed.add(sha));
    result.push({ row, commitShas });
  }
  return result;
}

/** Orders deployments by their time; the run number decides between equal times. */
function byDeploymentTime(
  a: { readonly run_number: number; readonly deployed_at: Date },
  b: { readonly run_number: number; readonly deployed_at: Date },
): number {
  return (
    a.deployed_at.getTime() - b.deployed_at.getTime() ||
    a.run_number - b.run_number
  );
}

/** Lists the commits that are reachable from `head` and not from `base`. */
async function listCommitsBetween(
  { octokit, repo }: GitHubClient,
  base: string,
  head: string,
): Promise<string[]> {
  // Named by its route: the types of the paginated method leave out `commits`.
  return octokit.paginate(
    'GET /repos/{owner}/{repo}/compare/{basehead}',
    { ...repo, basehead: `${base}...${head}`, per_page: PAGE_SIZE },
    ({ data }) => data.commits.map(({ sha }) => sha),
  );
}

/** Lists the commits since `since` that are reachable from `head`. */
async function listCommitsSince(
  { octokit, repo }: GitHubClient,
  head: string,
  since: Date,
): Promise<string[]> {
  return octokit.paginate(
    octokit.rest.repos.listCommits,
    { ...repo, sha: head, since: since.toISOString(), per_page: PAGE_SIZE },
    ({ data }) => data.map(({ sha }) => sha),
  );
}
