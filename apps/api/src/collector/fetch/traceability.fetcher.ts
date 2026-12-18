import {
  traceabilityReportSchema,
  type TraceabilityReport,
} from '@ai-native-sdlc/contracts';
import type { Insertable } from 'kysely';
import type {
  AcceptanceScenarioTable,
  TraceabilitySnapshotTable,
} from '../../db/tables';
import type { GitHubClient } from '../github/github.client';
import { fetchJsonArtifact, type JsonArtifact } from './json-artifact';

/** The branch whose CI runs publish the report. */
const MAIN_BRANCH = 'main';

/** The artifact of the report (contracts/traceability-report.md, "Where it appears"). */
const REPORT_ARTIFACT: JsonArtifact<TraceabilityReport> = {
  name: 'traceability-report',
  fileName: 'traceability-report.json',
  maxBytes: 1024 * 1024,
  schema: traceabilityReportSchema,
};

/** The result of {@link fetchTraceability}. */
export type FetchedTraceability =
  /** A new report was read; it replaces the stored snapshot and its scenarios. */
  | {
      readonly status: 'read';
      /** The row of the table `traceability_snapshot`. */
      readonly snapshot: Insertable<TraceabilitySnapshotTable>;
      /** The rows of the table `acceptance_scenario`. */
      readonly scenarios: readonly Insertable<AcceptanceScenarioTable>[];
    }
  /**
   * The stored snapshot describes the latest run already: its content stays,
   * and its report is available.
   */
  | { readonly status: 'stored' }
  /** The latest run has no readable report: the stored snapshot stays and is marked so. */
  | { readonly status: 'unavailable' };

/** The settings of {@link fetchTraceability}. */
export interface FetchTraceabilityOptions {
  /** The client of the tracked repository. */
  readonly client: GitHubClient;
  /** The file name of the CI workflow (`CI_WORKFLOW_FILE`). */
  readonly workflowFile: string;
  /** The commit of the stored snapshot, or `null` if no report was read yet. */
  readonly storedCommitSha: string | null;
}

/**
 * Reads the traceability report of the latest successful CI run on main
 * (contracts/traceability-report.md, "Consumer behavior").
 *
 * @remarks
 * A report that is missing, invalid, or of another commit is the result
 * `unavailable`, not an error, so that the collection run still succeeds. Any
 * other failed request fails the fetch (FR-020).
 *
 * @param options - The client, the workflow, and the stored commit.
 * @returns The rows of a new report, or why there are none.
 * @throws The `RequestError` of GitHub if a request fails.
 */
export async function fetchTraceability({
  client,
  workflowFile,
  storedCommitSha,
}: FetchTraceabilityOptions): Promise<FetchedTraceability> {
  const { octokit, repo } = client;
  // GitHub lists the newest run first.
  const { data } = await octokit.rest.actions.listWorkflowRuns({
    ...repo,
    workflow_id: workflowFile,
    branch: MAIN_BRANCH,
    event: 'push',
    status: 'success',
    per_page: 1,
  });
  const run = data.workflow_runs.at(0);
  if (!run) {
    return { status: 'unavailable' };
  }
  if (run.head_sha === storedCommitSha) {
    return { status: 'stored' };
  }
  const result = await fetchJsonArtifact(
    client,
    Number(run.id),
    REPORT_ARTIFACT,
  );
  if (
    result.status !== 'valid' ||
    result.document.commitSha !== run.head_sha ||
    !isStorable(result.document)
  ) {
    return { status: 'unavailable' };
  }
  return { status: 'read', ...toRows(result.document) };
}

/** Whether the database can store the test names: a text of PostgreSQL cannot hold U+0000. */
function isStorable({ scenarios }: TraceabilityReport): boolean {
  return scenarios.every(({ tests }) =>
    tests.every((name) => !name.includes('\0')),
  );
}

/** Builds the rows of a report. */
function toRows(report: TraceabilityReport) {
  return {
    snapshot: {
      id: 1 as const,
      commit_sha: report.commitSha,
      generated_at: new Date(report.generatedAt),
      unknown_scenario_ids: report.unknownScenarioIds,
      report_available: true,
    },
    scenarios: report.scenarios.map(({ id, spec, tests }) => ({
      scenario_id: id,
      spec_id: spec,
      covering_tests: tests,
    })),
  };
}
