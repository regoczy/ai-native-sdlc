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
  deploymentRecordFixture,
  deployRunFixture,
  type WorkflowRunFixture,
} from '../testing/fixtures/deployments';
import { fixtureSha } from '../testing/fixtures/pull-requests';
import { fetchDeployments, type StoredDeployment } from './deployments.fetcher';

const NOW = new Date('2026-12-18T12:00:00Z');
const REPO = '/repos/owner/name';
const RUNS = `GET ${REPO}/actions/workflows/deploy.yml/runs`;
const HISTORY = `GET ${REPO}/commits`;

const artifactsOf = (run: WorkflowRunFixture) =>
  `GET ${REPO}/actions/runs/${run.id}/artifacts`;
const downloadOf = (run: WorkflowRunFixture) =>
  `GET ${REPO}/actions/artifacts/${run.id}/zip`;
const compareOf = (base: number, head: number) =>
  `GET ${REPO}/compare/${fixtureSha(base)}...${fixtureSha(head)}`;

/** The answer of the list of runs. */
function runList(...runs: readonly WorkflowRunFixture[]): FixtureResponse {
  return ok({ total_count: runs.length, workflow_runs: runs });
}

/** The answer of the list of artifacts of a run; the artifact has the ID of the run. */
function artifactList(
  run: WorkflowRunFixture,
  expired = false,
  sizeInBytes = 1024,
): FixtureResponse {
  return ok({
    total_count: 1,
    artifacts: [
      {
        id: run.id,
        name: 'deployment-record',
        expired,
        size_in_bytes: sizeInBytes,
      },
    ],
  });
}

/** The routes of a run whose artifact holds one file. */
function artifactRoutes(
  run: WorkflowRunFixture,
  text: string,
  fileName = 'deployment-record.json',
): FixtureRoutes {
  return {
    [artifactsOf(run)]: artifactList(run),
    [downloadOf(run)]: ok(artifactArchiveFixture(fileName, text)),
  };
}

/** The routes of a run with a valid record, changed by the overrides. */
function recordRoutes(
  run: WorkflowRunFixture,
  overrides: Readonly<Record<string, unknown>> = {},
): FixtureRoutes {
  return artifactRoutes(
    run,
    JSON.stringify(deploymentRecordFixture(run, overrides)),
  );
}

/** Commits of a list or a comparison, named by their numbers. */
function commits(...numbers: readonly number[]) {
  return numbers.map((number) => ({ sha: fixtureSha(number) }));
}

/** The answer of a comparison with one page. */
function comparison(...numbers: readonly number[]): FixtureResponse {
  return ok({
    url: 'https://api.github.com/fixture',
    total_commits: numbers.length,
    commits: commits(...numbers),
  });
}

/** A deployment of `fixtureSha(runNumber)` that is stored with a valid record. */
function storedDeployment(
  runNumber: number,
  overrides: Partial<StoredDeployment> = {},
): StoredDeployment {
  return {
    run_number: runNumber,
    sha: fixtureSha(runNumber),
    deployed_at: new Date('2026-12-09T10:00:00Z'),
    record_status: 'valid',
    ...overrides,
  };
}

function run(
  routes: FixtureRoutes,
  storedDeployments: readonly StoredDeployment[] = [],
  storedCommitShas: readonly string[] = [],
) {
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
    result: fetchDeployments({
      client,
      workflowFile: 'deploy.yml',
      storedDeployments,
      storedCommitShas,
      now: NOW,
    }),
    requests: fixture.requests,
  };
}

describe('fetchDeployments', () => {
  const run57 = deployRunFixture(57);
  const run58 = deployRunFixture(58);
  const run59 = deployRunFixture(59);

  describe('list of runs', () => {
    it('asks for the successful runs that workflow_dispatch started on main in the last 120 days', async () => {
      const { result, requests } = run({ [RUNS]: runList() });

      await expect(result).resolves.toEqual({ added: [], repaired: [] });
      expect(requests).toHaveLength(1);
      expect(Object.fromEntries(requests[0].url.searchParams)).toMatchObject({
        event: 'workflow_dispatch',
        branch: 'main',
        status: 'success',
        created: '>=2026-08-20T12:00:00.000Z',
      });
    });

    it('ignores a run of another event, of another branch, or with a commit of another repository', async () => {
      const others = [
        deployRunFixture(60, { event: 'pull_request' }),
        deployRunFixture(61, { event: 'push' }),
        deployRunFixture(62, { head_branch: 'release' }),
        deployRunFixture(63, { head_repository: { full_name: 'fork/name' } }),
      ];
      // GitHub may give the name of the tracked repository in another case.
      const tracked = deployRunFixture(57, {
        head_repository: { full_name: 'Owner/Name' },
      });
      const { result, requests } = run({
        [RUNS]: runList(...others, tracked),
        ...recordRoutes(tracked),
        [HISTORY]: ok([]),
      });

      const { added, repaired } = await result;
      expect(added.map(({ row }) => row.run_number)).toEqual([57]);
      expect(repaired).toEqual([]);
      const paths = requests.map(({ url }) => url.pathname);
      for (const other of others) {
        expect(paths).not.toContain(
          `${REPO}/actions/runs/${other.id}/artifacts`,
        );
      }
    });

    it('ignores a run of another event also when it is stored without a valid record', async () => {
      const { result, requests } = run(
        { [RUNS]: runList(deployRunFixture(57, { event: 'pull_request' })) },
        [storedDeployment(57, { record_status: 'missing' })],
      );

      await expect(result).resolves.toEqual({ added: [], repaired: [] });
      expect(requests).toHaveLength(1);
    });

    it('reads every page and returns a run that is on two pages once', async () => {
      const { result } = run({
        [RUNS]: ({ url }) => {
          if (url.searchParams.get('page') === '2') {
            return runList(run58, run57);
          }
          const next = new URL(url);
          next.searchParams.set('page', '2');
          return ok(
            { total_count: 2, workflow_runs: [run58] },
            { link: `<${next.href}>; rel="next"` },
          );
        },
        ...recordRoutes(run57),
        ...recordRoutes(run58),
        [HISTORY]: ok([]),
        [compareOf(57, 58)]: comparison(58),
      });

      const { added } = await result;
      expect(added.map(({ row }) => row.run_number)).toEqual([57, 58]);
    });

    it('fails when the runs cannot be listed', async () => {
      const { result } = run({ [RUNS]: errorResponse(500, 'Server Error') });

      await expect(result).rejects.toMatchObject({ status: 500 });
    });
  });

  describe('deployment record', () => {
    /** Fetches run 57 as the only new deployment and returns its row. */
    async function fetchRow(routes: FixtureRoutes) {
      const { added } = await run({
        [RUNS]: runList(run57),
        [HISTORY]: ok([]),
        ...routes,
      }).result;
      expect(added).toHaveLength(1);
      return added[0].row;
    }

    it('returns the row of a planned deployment', async () => {
      expect(await fetchRow(recordRoutes(run57))).toEqual({
        run_number: 57,
        run_id: 9057,
        sha: fixtureSha(57),
        deployed_at: new Date('2026-12-10T10:20:00Z'),
        record_status: 'valid',
        type: 'planned',
        resolves_incident_number: null,
      });
    });

    it('returns the incident of an unplanned deployment', async () => {
      const routes = recordRoutes(run57, {
        type: 'unplanned',
        resolvesIncident: 142,
      });

      expect(await fetchRow(routes)).toMatchObject({
        record_status: 'valid',
        type: 'unplanned',
        resolves_incident_number: 142,
      });
    });

    it('asks for the artifact by its name', async () => {
      const { result, requests } = run({
        [RUNS]: runList(run57),
        [HISTORY]: ok([]),
        ...recordRoutes(run57),
      });
      await result;

      const list = requests.find(({ url }) =>
        url.pathname.endsWith('/artifacts'),
      );
      expect(list?.url.searchParams.get('name')).toBe('deployment-record');
    });

    it.each<[string, FixtureRoutes]>([
      [
        'there is no artifact',
        { [artifactsOf(run57)]: ok({ total_count: 0, artifacts: [] }) },
      ],
      [
        'the artifact is expired',
        { [artifactsOf(run57)]: artifactList(run57, true) },
      ],
      [
        'the artifact is deleted before the download',
        {
          [artifactsOf(run57)]: artifactList(run57),
          [downloadOf(run57)]: errorResponse(404, 'Not Found'),
        },
      ],
      [
        'the artifact expires before the download',
        {
          [artifactsOf(run57)]: artifactList(run57),
          [downloadOf(run57)]: errorResponse(410, 'Gone'),
        },
      ],
    ])('marks the record as missing when %s', async (_, routes) => {
      expect(await fetchRow(routes)).toEqual({
        run_number: 57,
        run_id: 9057,
        sha: fixtureSha(57),
        deployed_at: new Date('2026-12-10T10:30:00Z'),
        record_status: 'missing',
        type: null,
        resolves_incident_number: null,
      });
    });

    it.each<[string, FixtureRoutes]>([
      ['is not JSON', artifactRoutes(run57, '{')],
      ['fails the schema', recordRoutes(run57, { type: 'hotfix' })],
      [
        'is larger than 16 KB',
        recordRoutes(run57, { note: 'x'.repeat(16 * 1024) }),
      ],
      [
        'has another run number',
        recordRoutes(run57, { runNumber: 58, deploymentId: 'deploy-58' }),
      ],
      ['has another run ID', recordRoutes(run57, { runId: 9058 })],
      ['has another commit', recordRoutes(run57, { sha: fixtureSha(58) })],
      [
        'names an incident number that cannot be stored',
        recordRoutes(run57, {
          type: 'unplanned',
          resolvesIncident: 2_147_483_648,
        }),
      ],
      [
        'has another file name',
        artifactRoutes(
          run57,
          JSON.stringify(deploymentRecordFixture(run57)),
          'record.json',
        ),
      ],
    ])('marks a record as invalid that %s', async (_, routes) => {
      expect(await fetchRow(routes)).toMatchObject({
        deployed_at: new Date('2026-12-10T10:30:00Z'),
        record_status: 'invalid',
        type: null,
        resolves_incident_number: null,
      });
    });

    it('marks the record as invalid without a download when GitHub lists the archive as larger than 16 KB plus 4 KB', async () => {
      const { result, requests } = run({
        [RUNS]: runList(run57),
        [HISTORY]: ok([]),
        [artifactsOf(run57)]: artifactList(run57, false, 20 * 1024 + 1),
      });

      const { added } = await result;
      expect(added.map(({ row }) => row.record_status)).toEqual(['invalid']);
      expect(requests.map(({ url }) => url.pathname)).not.toContain(
        `${REPO}/actions/artifacts/${run57.id}/zip`,
      );
    });

    it('downloads an archive that GitHub lists as exactly 16 KB plus 4 KB', async () => {
      expect(
        await fetchRow({
          ...recordRoutes(run57),
          [artifactsOf(run57)]: artifactList(run57, false, 20 * 1024),
        }),
      ).toMatchObject({ record_status: 'valid' });
    });

    it.each([403, 500])(
      'fails as a whole when the download answers with %s',
      async (status) => {
        const { result } = run({
          [RUNS]: runList(run57),
          [artifactsOf(run57)]: artifactList(run57),
          [downloadOf(run57)]: errorResponse(status, 'Error'),
        });

        await expect(result).rejects.toMatchObject({ status });
      },
    );
  });

  describe('stored deployments', () => {
    it('reads nothing more for a deployment stored with a valid record', async () => {
      const { result, requests } = run({ [RUNS]: runList(run57) }, [
        storedDeployment(57),
      ]);

      await expect(result).resolves.toEqual({ added: [], repaired: [] });
      expect(requests).toHaveLength(1);
    });

    it.each(['missing', 'invalid'] as const)(
      'returns a deployment stored as %s as repaired, without reading its commits',
      async (record_status) => {
        // A request for commits has no fixture and would fail.
        const { result } = run(
          { [RUNS]: runList(run57), ...recordRoutes(run57) },
          [storedDeployment(57, { record_status })],
        );

        const { added, repaired } = await result;
        expect(added).toEqual([]);
        expect(repaired).toMatchObject([
          { run_number: 57, record_status: 'valid', type: 'planned' },
        ]);
      },
    );

    it('returns nothing for a stored deployment whose record is still not valid', async () => {
      const { result } = run(
        {
          [RUNS]: runList(run57),
          [artifactsOf(run57)]: artifactList(run57, true),
        },
        [storedDeployment(57, { record_status: 'invalid' })],
      );

      await expect(result).resolves.toEqual({ added: [], repaired: [] });
    });
  });

  describe('commit set', () => {
    /** Fetches the new deployments and returns the numbers of their commits by run number. */
    async function fetchCommits(...args: Parameters<typeof run>) {
      const { added } = await run(...args).result;
      return added.map(({ row, commitShas }) => [
        row.run_number,
        commitShas.map((sha) => parseInt(sha, 16)),
      ]);
    }

    it('reads the history of the horizon for the earliest known deployment', async () => {
      const { result, requests } = run({
        [RUNS]: runList(run57),
        ...recordRoutes(run57),
        [HISTORY]: ok(commits(57, 56)),
      });

      const { added } = await result;
      expect(added[0].commitShas).toEqual([fixtureSha(57), fixtureSha(56)]);
      const history = requests.find(({ url }) =>
        url.pathname.endsWith('/commits'),
      );
      expect(Object.fromEntries(history?.url.searchParams ?? [])).toMatchObject(
        {
          sha: fixtureSha(57),
          since: '2026-08-20T12:00:00.000Z',
        },
      );
    });

    it('compares with the latest stored deployment, also one from before the horizon', async () => {
      const result = await fetchCommits(
        {
          [RUNS]: runList(run57),
          ...recordRoutes(run57),
          [compareOf(50, 57)]: comparison(51, 57),
        },
        [
          storedDeployment(50, {
            deployed_at: new Date('2026-05-02T00:00:00Z'),
          }),
          storedDeployment(49, {
            deployed_at: new Date('2026-05-01T00:00:00Z'),
          }),
        ],
      );

      expect(result).toEqual([[57, [51, 57]]]);
    });

    it('reads every page of a comparison', async () => {
      const result = await fetchCommits(
        {
          [RUNS]: runList(run57),
          ...recordRoutes(run57),
          [compareOf(50, 57)]: ({ url }) => {
            if (url.searchParams.get('page') === '2') {
              return comparison(57);
            }
            const next = new URL(url);
            next.searchParams.set('page', '2');
            return ok(
              {
                url: 'https://api.github.com/fixture',
                total_commits: 2,
                commits: commits(56),
              },
              { link: `<${next.href}>; rel="next"` },
            );
          },
        },
        [storedDeployment(50)],
      );

      expect(result).toEqual([[57, [56, 57]]]);
    });

    it('orders the deployments by their time, not by their run number', async () => {
      // Run 57 waited for its approval until after run 58 was deployed.
      const result = await fetchCommits(
        {
          [RUNS]: runList(run58, run57),
          ...recordRoutes(run57, { deployedAt: '2026-12-10T12:00:00Z' }),
          ...recordRoutes(run58, { deployedAt: '2026-12-10T11:00:00Z' }),
          [compareOf(50, 58)]: comparison(57, 58),
          [compareOf(58, 57)]: comparison(),
        },
        [storedDeployment(50)],
      );

      expect(result).toEqual([
        [58, [57, 58]],
        [57, []],
      ]);
    });

    it('gives a rollback no commits and the next deployment only the new ones', async () => {
      const rollback = deployRunFixture(58, { head_sha: fixtureSha(50) });
      const result = await fetchCommits(
        {
          [RUNS]: runList(run59, rollback, run57),
          ...recordRoutes(run57, { deployedAt: '2026-12-10T10:00:00Z' }),
          ...recordRoutes(rollback, { deployedAt: '2026-12-10T11:00:00Z' }),
          ...recordRoutes(run59, { deployedAt: '2026-12-10T12:00:00Z' }),
          [compareOf(50, 57)]: comparison(56, 57),
          [compareOf(57, 50)]: comparison(),
          [compareOf(50, 59)]: comparison(56, 57, 59),
        },
        [storedDeployment(50)],
      );

      expect(result).toEqual([
        [57, [56, 57]],
        [58, []],
        [59, [59]],
      ]);
    });

    it('leaves out the stored commits after a stored rollback', async () => {
      const result = await fetchCommits(
        {
          [RUNS]: runList(run59),
          ...recordRoutes(run59),
          [compareOf(50, 59)]: comparison(57, 59),
        },
        [
          storedDeployment(57, {
            deployed_at: new Date('2026-12-08T00:00:00Z'),
          }),
          storedDeployment(58, { sha: fixtureSha(50) }),
        ],
        [fixtureSha(57)],
      );

      expect(result).toEqual([[59, [59]]]);
    });

    it('fails as a whole when a comparison cannot be read', async () => {
      const { result } = run(
        {
          [RUNS]: runList(run57),
          ...recordRoutes(run57),
          [compareOf(50, 57)]: errorResponse(500, 'Server Error'),
        },
        [storedDeployment(50)],
      );

      await expect(result).rejects.toMatchObject({ status: 500 });
    });
  });

  it('returns no account of the run', async () => {
    const { result } = run({
      [RUNS]: runList(run57),
      ...recordRoutes(run57),
      [HISTORY]: ok(commits(57)),
    });

    expect(JSON.stringify(await result)).not.toMatch(/fixture|3001/i);
  });
});
