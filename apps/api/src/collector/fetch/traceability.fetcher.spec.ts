import { Octokit } from 'octokit';
import { describe, expect, it } from 'vitest';
import type { GitHubClient } from '../github/github.client';
import {
  createFixtureFetch,
  errorResponse,
  ok,
  type FixtureResponse,
  type FixtureRoutes,
} from '../testing/fixture-fetch';
import {
  artifactArchiveFixture,
  deployRunFixture,
} from '../testing/fixtures/deployments';
import { fixtureSha } from '../testing/fixtures/pull-requests';
import { traceabilityReportFixture } from '../testing/fixtures/traceability';
import { fetchTraceability } from './traceability.fetcher';

const REPO = '/repos/owner/name';
const RUNS = `GET ${REPO}/actions/workflows/ci.yml/runs`;

// A workflow run has the same fields for every workflow.
const ciRun = deployRunFixture(80);
const ARTIFACTS = `GET ${REPO}/actions/runs/${ciRun.id}/artifacts`;
const DOWNLOAD = `GET ${REPO}/actions/artifacts/700/zip`;

const latestRun = { [RUNS]: ok({ total_count: 1, workflow_runs: [ciRun] }) };

/** The answer of the list of artifacts of the run. */
function artifactList(expired = false, sizeInBytes = 1024): FixtureResponse {
  return ok({
    total_count: 1,
    artifacts: [
      {
        id: 700,
        name: 'traceability-report',
        expired,
        size_in_bytes: sizeInBytes,
      },
    ],
  });
}

/** The routes of the artifact of the run, which holds one file. */
function artifactRoutes(
  text: string,
  fileName = 'traceability-report.json',
): FixtureRoutes {
  return {
    [ARTIFACTS]: artifactList(),
    [DOWNLOAD]: ok(artifactArchiveFixture(fileName, text)),
  };
}

/** The routes of a run with a valid report, changed by the overrides. */
function reportRoutes(
  overrides: Readonly<Record<string, unknown>> = {},
): FixtureRoutes {
  return artifactRoutes(
    JSON.stringify(traceabilityReportFixture(ciRun, overrides)),
  );
}

function run(routes: FixtureRoutes, storedCommitSha: string | null = null) {
  const fixture = createFixtureFetch(routes);
  // The authentication of the client has its own tests (github.client.spec.ts).
  const client: GitHubClient = {
    octokit: new Octokit({
      request: { fetch: fixture.fetch },
      retry: { enabled: false },
    }),
    repo: { owner: 'owner', repo: 'name' },
  };
  return {
    result: fetchTraceability({
      client,
      workflowFile: 'ci.yml',
      storedCommitSha,
    }),
    requests: fixture.requests,
  };
}

describe('fetchTraceability', () => {
  it('asks for the latest successful push run on main and for the artifact by its name', async () => {
    const { result, requests } = run({ ...latestRun, ...reportRoutes() });
    await result;

    expect(requests).toHaveLength(3);
    expect(Object.fromEntries(requests[0].url.searchParams)).toEqual({
      branch: 'main',
      event: 'push',
      status: 'success',
      per_page: '1',
    });
    expect(requests[1].url.searchParams.get('name')).toBe(
      'traceability-report',
    );
  });

  it.each([null, fixtureSha(79)])(
    'returns the rows of a new report when the stored commit is %s',
    async (storedCommitSha) => {
      const { result } = run(
        { ...latestRun, ...reportRoutes() },
        storedCommitSha,
      );

      await expect(result).resolves.toEqual({
        status: 'read',
        snapshot: {
          id: 1,
          commit_sha: fixtureSha(80),
          generated_at: new Date('2026-12-10T10:25:00Z'),
          unknown_scenario_ids: ['001/US7-AS1'],
          report_available: true,
        },
        scenarios: [
          {
            scenario_id: '001/US1-AS1',
            spec_id: '001',
            covering_tests: [
              'dashboard > 001/US1-AS1 shows the delivery metrics',
            ],
          },
          { scenario_id: '001/US1-AS2', spec_id: '001', covering_tests: [] },
        ],
      });
    },
  );

  it('downloads nothing when the report of the run is already stored', async () => {
    const { result, requests } = run(latestRun, fixtureSha(80));

    await expect(result).resolves.toEqual({ status: 'stored' });
    expect(requests).toHaveLength(1);
  });

  it.each<[string, FixtureRoutes]>([
    [
      'there is no successful run',
      { [RUNS]: ok({ total_count: 0, workflow_runs: [] }) },
    ],
    [
      'there is no artifact',
      { [ARTIFACTS]: ok({ total_count: 0, artifacts: [] }) },
    ],
    ['the artifact is expired', { [ARTIFACTS]: artifactList(true) }],
    [
      'the artifact is deleted before the download',
      {
        [ARTIFACTS]: artifactList(),
        [DOWNLOAD]: errorResponse(404, 'Not Found'),
      },
    ],
    [
      'the artifact expires before the download',
      { [ARTIFACTS]: artifactList(), [DOWNLOAD]: errorResponse(410, 'Gone') },
    ],
    ['the file is not JSON', artifactRoutes('{')],
    [
      'the file has another name',
      artifactRoutes(
        JSON.stringify(traceabilityReportFixture(ciRun)),
        'report.json',
      ),
    ],
    [
      'the file is larger than 1 MB',
      reportRoutes({ note: 'x'.repeat(1024 * 1024) }),
    ],
    ['the report fails the schema', reportRoutes({ schemaVersion: 2 })],
    [
      'the report describes another commit',
      reportRoutes({ commitSha: fixtureSha(79) }),
    ],
    [
      'a test name contains U+0000',
      reportRoutes({
        scenarios: [{ id: '001/US1-AS1', spec: '001', tests: ['a\0b'] }],
      }),
    ],
  ])('returns "unavailable" when %s', async (_, routes) => {
    const { result } = run({ ...latestRun, ...routes }, fixtureSha(79));

    await expect(result).resolves.toEqual({ status: 'unavailable' });
  });

  it('returns "unavailable" without a download when GitHub lists the archive as larger than 1 MB plus 4 KB', async () => {
    const { result, requests } = run(
      { ...latestRun, [ARTIFACTS]: artifactList(false, 1028 * 1024 + 1) },
      fixtureSha(79),
    );

    await expect(result).resolves.toEqual({ status: 'unavailable' });
    expect(requests.map(({ url }) => url.pathname)).not.toContain(
      `${REPO}/actions/artifacts/700/zip`,
    );
  });

  it.each<[string, FixtureRoutes]>([
    ['the runs', { [RUNS]: errorResponse(500, 'Error') }],
    ['the artifacts', { [ARTIFACTS]: errorResponse(500, 'Error') }],
    [
      'the archive',
      { [ARTIFACTS]: artifactList(), [DOWNLOAD]: errorResponse(500, 'Error') },
    ],
  ])('fails when GitHub cannot return %s', async (_, routes) => {
    const { result } = run({ ...latestRun, ...routes });

    await expect(result).rejects.toMatchObject({ status: 500 });
  });

  it('returns no account of the run', async () => {
    const { result } = run({ ...latestRun, ...reportRoutes() });

    expect(JSON.stringify(await result)).not.toMatch(/fixture|3001/i);
  });
});
