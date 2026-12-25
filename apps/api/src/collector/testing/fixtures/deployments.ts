import { strToU8, zipSync } from 'fflate';
import { FIXTURE_ACCOUNTS, fixtureSha } from './pull-requests';

/** The fields of a workflow run of the GitHub REST API that the collector reads. */
export interface WorkflowRunFixture {
  readonly id: number;
  readonly run_number: number;
  readonly head_sha: string;
  readonly created_at: string;
  readonly updated_at: string;
  /** The event that started the run. */
  readonly event: string;
  /** The branch of the run. */
  readonly head_branch: string;
  /** The repository of the commit of the run. */
  readonly head_repository: { readonly full_name: string };
  /** The account that started the run; the collector must not return it. */
  readonly actor: { readonly id: number; readonly login: string };
}

/**
 * A successful run of the deploy workflow on 2026-12-10, started with
 * `workflow_dispatch` on `main` of the repository `owner/name`.
 *
 * @param runNumber - The run number; the ID of the run is 9000 plus this
 * number, and the deployed commit is `fixtureSha(runNumber)`.
 * @param overrides - The fields that differ.
 */
export function deployRunFixture(
  runNumber: number,
  overrides: Partial<WorkflowRunFixture> = {},
): WorkflowRunFixture {
  return {
    id: 9000 + runNumber,
    run_number: runNumber,
    head_sha: fixtureSha(runNumber),
    created_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-10T10:30:00Z',
    event: 'workflow_dispatch',
    head_branch: 'main',
    head_repository: { full_name: 'owner/name' },
    actor: FIXTURE_ACCOUNTS.person,
    ...overrides,
  };
}

/**
 * The valid `planned` deployment record of a run, deployed at 10:20.
 *
 * @param run - The run that published the record.
 * @param overrides - The fields that differ.
 */
export function deploymentRecordFixture(
  run: WorkflowRunFixture,
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    deploymentId: `deploy-${run.run_number}`,
    runNumber: run.run_number,
    runId: run.id,
    sha: run.head_sha,
    type: 'planned',
    resolvesIncident: null,
    deployedAt: '2026-12-10T10:20:00Z',
    ...overrides,
  };
}

/**
 * A zip archive with one text file, as GitHub serves a workflow artifact.
 *
 * @param fileName - The name of the file.
 * @param text - The content of the file.
 */
export function artifactArchiveFixture(
  fileName: string,
  text: string,
): Uint8Array {
  return zipSync({ [fileName]: strToU8(text) });
}
