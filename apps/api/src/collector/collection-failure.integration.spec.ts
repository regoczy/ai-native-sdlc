import { generateKeyPairSync } from 'node:crypto';
import { formatWithOptions } from 'node:util';
import { Logger } from '@nestjs/common';
import { sql } from 'kysely';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { AppConfig } from '../config/config';
import { TEST_CONFIG } from '../config/testing';
import { createTestDatabase, type TestDatabase } from '../db/testing';
import { createLogger } from '../http/logger';
import { CollectionRunService } from './collection-run.service';
import {
  createFixtureFetch,
  errorResponse,
  FIXTURE_INSTALLATION_TOKEN,
  type FixtureRoutes,
  installationTokenRoute,
  ok,
  rateLimited,
} from './testing/fixture-fetch';
import {
  artifactArchiveFixture,
  deploymentRecordFixture,
  deployRunFixture,
} from './testing/fixtures/deployments';
import { incidentFixture } from './testing/fixtures/issues';
import {
  commitFixture,
  FIXTURE_AGENT_ACCOUNT_ID,
  fixtureSha,
  pullRequestFixture,
} from './testing/fixtures/pull-requests';
import {
  aiReviewFixture,
  FIXTURE_AI_REVIEWER_ACCOUNT_ID,
  resultBlockFixture,
} from './testing/fixtures/reviews';
import { traceabilityReportFixture } from './testing/fixtures/traceability';

/** A key made for the test run, so that no key is stored in the repository. */
const { privateKey: PRIVATE_KEY } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

/**
 * The installation token and each line of the private key: JSON escapes the
 * line breaks of the key, so the key as a whole would never be found.
 */
const SECRETS = [
  FIXTURE_INSTALLATION_TOKEN,
  ...PRIVATE_KEY.split('\n').filter((line) => line !== ''),
];

/** The text of a response that repeats the credentials of the collector. */
const LEAKING_TEXT = `Fixture response text ${FIXTURE_INSTALLATION_TOKEN} ${PRIVATE_KEY}`;

const INSTALLATION_ID = 7890123;
const REPO = '/repos/owner/name';
const ISSUES = `GET ${REPO}/issues`;
/** Read after the changes, the reviews, and the incidents. */
const DEPLOY_RUNS = `GET ${REPO}/actions/workflows/deploy.yml/runs`;
/** Read after the deployments. */
const CI_RUNS = `GET ${REPO}/actions/workflows/ci.yml/runs`;

/** The routes of a workflow run whose artifact holds one JSON file. */
function artifactRoutes(
  runId: number,
  name: string,
  document: object,
): FixtureRoutes {
  return {
    [`GET ${REPO}/actions/runs/${runId}/artifacts`]: ok({
      total_count: 1,
      artifacts: [{ id: runId, name, expired: false }],
    }),
    [`GET ${REPO}/actions/artifacts/${runId}/zip`]: ok(
      artifactArchiveFixture(`${name}.json`, JSON.stringify(document)),
    ),
  };
}

/** A repository with one change, one finding, one deployment, and one incident. */
function repositoryRoutes(): FixtureRoutes {
  const deployRun = deployRunFixture(57);
  const ciRun = deployRunFixture(80);
  return {
    ...installationTokenRoute(INSTALLATION_ID),
    [`GET ${REPO}/pulls`]: ok([
      // Updated now: the fetch leaves out what is older than the horizon.
      pullRequestFixture(57, { updated_at: new Date().toISOString() }),
    ]),
    [`GET ${REPO}/pulls/57/commits`]: ok([commitFixture()]),
    [`GET ${REPO}/pulls/57/reviews`]: ok([
      aiReviewFixture(1, {
        body: resultBlockFixture([{ title: 'Fixture', severity: 'low' }]),
      }),
    ]),
    [ISSUES]: ok([incidentFixture(12)]),
    [DEPLOY_RUNS]: ok({ total_count: 1, workflow_runs: [deployRun] }),
    [`GET ${REPO}/commits`]: ok([{ sha: fixtureSha(57) }]),
    ...artifactRoutes(
      deployRun.id,
      'deployment-record',
      deploymentRecordFixture(deployRun),
    ),
    [CI_RUNS]: ok({ total_count: 1, workflow_runs: [ciRun] }),
    ...artifactRoutes(
      ciRun.id,
      'traceability-report',
      traceabilityReportFixture(ciRun),
    ),
  };
}

/**
 * The same repository later: change 57 has a new marker and no finding, change
 * 58 is merged, and incident 12 is replaced by 13.
 *
 * @remarks
 * Everything that differs is read before the deployments, so a run that fails
 * there and still writes what it has read changes the stored data.
 */
function changedRepositoryRoutes(): FixtureRoutes {
  const updated_at = new Date().toISOString();
  return {
    ...repositoryRoutes(),
    [`GET ${REPO}/pulls`]: ok([
      pullRequestFixture(58, { updated_at }),
      pullRequestFixture(57, { labels: [{ name: 'ai-assisted' }], updated_at }),
    ]),
    [`GET ${REPO}/pulls/57/reviews`]: ok([aiReviewFixture(1)]),
    [`GET ${REPO}/pulls/58/commits`]: ok([commitFixture()]),
    [`GET ${REPO}/pulls/58/reviews`]: ok([]),
    [ISSUES]: ok([incidentFixture(12, { labels: [] }), incidentFixture(13)]),
  };
}

// A request takes about 0.2 s on Windows (see
// collection-run.service.integration.spec.ts).
describe('failing collection', { timeout: 30_000 }, () => {
  let database: TestDatabase;
  let config: AppConfig;
  /** Everything written to the output of the process, by any logger. */
  let output: string[];

  beforeAll(async () => {
    database = await createTestDatabase();
    config = {
      ...TEST_CONFIG,
      databaseUrl: database.url,
      collector: {
        enabled: true,
        githubAppId: 123456,
        githubAppInstallationId: INSTALLATION_ID,
        githubAppPrivateKey: PRIVATE_KEY,
        agentAccountId: FIXTURE_AGENT_ACCOUNT_ID,
        aiReviewerAccountId: FIXTURE_AI_REVIEWER_ACCOUNT_ID,
        deployWorkflowFile: 'deploy.yml',
        ciWorkflowFile: 'ci.yml',
      },
    };
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    output = [];
    // The logger of the application writes to the streams, `octokit` to the
    // console.
    Logger.overrideLogger(createLogger());
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk) => {
        output.push(Buffer.from(chunk as string | Uint8Array).toString());
        return true;
      });
    }
    for (const method of ['debug', 'info', 'log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        // In full, as `octokit` may log an object: by default, the console cuts
        // nested objects and long values.
        output.push(
          formatWithOptions(
            { depth: null, maxArrayLength: null, maxStringLength: null },
            ...args,
          ),
        );
      });
    }
    await sql`truncate change, deployment, incident, acceptance_scenario,
      traceability_snapshot, collection_run restart identity cascade`.execute(
      database.db,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Logger.overrideLogger(true);
  });

  /** Starts a run that must start. */
  async function started(fetch: typeof globalThis.fetch) {
    // The time limit is the real one of 10 minutes.
    const service = new CollectionRunService(config, database.db, {
      fetch,
      waitUnitMs: 0,
    });
    const start = await service.start('scheduled');
    if (start.status !== 'started') {
      throw new Error('The run did not start');
    }
    return start;
  }

  /** Does one run and returns how it ended and the routes it requested. */
  async function collect(routes: FixtureRoutes) {
    const { fetch, requests } = createFixtureFetch(routes);
    const { finished } = await started(fetch);
    return {
      outcome: await finished,
      requested: requests.map(({ method, url }) => `${method} ${url.pathname}`),
    };
  }

  const runs = () =>
    database.db
      .selectFrom('collection_run')
      .selectAll()
      .orderBy('id')
      .execute();

  /**
   * The rows of every table except `collection_run`, generated IDs included:
   * a failed run does not even replace a row by an equal one.
   */
  async function facts(): Promise<Record<string, unknown[]>> {
    const { rows: tables } = await sql<{ name: string }>`
      select table_name as name from information_schema.tables
      where table_schema = 'public' and table_name <> 'collection_run'
        and table_name not like 'kysely%'`.execute(database.db);
    const stored: Record<string, unknown[]> = {};
    for (const { name } of tables) {
      const { rows } = await sql`
        select to_jsonb(t) as row from ${sql.table(name)} as t
        order by 1`.execute(database.db);
      stored[name] = rows;
    }
    return stored;
  }

  it.each([
    {
      failure: 'an error in the middle of the fetch',
      response: errorResponse(502, LEAKING_TEXT),
      status: 502,
    },
    {
      failure: 'a rate limit that outlasts the time limit',
      response: { ...rateLimited(60 * 60), body: { message: LEAKING_TEXT } },
      status: 403,
    },
  ])(
    'keeps the facts, records a failed run, and logs no credential after $failure (FR-020, FR-023, SC-006)',
    async ({ response, status }) => {
      expect((await collect(repositoryRoutes())).outcome).toBe('succeeded');
      const stored = await facts();
      expect(stored['change']).toHaveLength(1);
      expect(stored['review_finding']).toHaveLength(1);
      expect(stored['incident']).toHaveLength(1);

      const { outcome, requested } = await collect({
        ...changedRepositoryRoutes(),
        [DEPLOY_RUNS]: response,
      });

      expect(outcome).toBe('failed');
      // It failed in the middle: after the incidents, before the report.
      expect(requested).toContain(ISSUES);
      expect(requested).toContain(DEPLOY_RUNS);
      expect(requested).not.toContain(CI_RUNS);
      expect(await facts()).toEqual(stored);
      const recorded = await runs();
      expect(recorded).toMatchObject([
        { outcome: 'succeeded' },
        {
          outcome: 'failed',
          finished_at: expect.any(Date),
          item_counts: null,
          error_summary: `GitHubRequestError: GitHub answered a request with status ${status}; caused by HttpError`,
        },
      ]);

      const logs = output.join('');
      expect(logs).toContain(`status ${status}`);
      for (const secret of SECRETS) {
        expect(logs).not.toContain(secret);
        expect(recorded[1].error_summary).not.toContain(secret);
      }

      // The next run writes what the failed one had read: there was something
      // to write.
      expect((await collect(changedRepositoryRoutes())).outcome).toBe(
        'succeeded',
      );
      const updated = await facts();
      expect(updated['change']).toHaveLength(2);
      expect(updated['review_finding']).toEqual([]);
      expect(updated['incident']).not.toEqual(stored['incident']);
    },
  );

  it('refuses a second run while one holds the lock, until that one has failed (FR-020)', async () => {
    const failing = createFixtureFetch({
      ...repositoryRoutes(),
      [DEPLOY_RUNS]: errorResponse(403, 'Fixture response text'),
    });
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const first = await started(async (input, init) => {
      await gate;
      return failing.fetch(input, init);
    });

    // Another instance of the service, as in a second container.
    const second = createFixtureFetch(repositoryRoutes());
    const other = new CollectionRunService(config, database.db, {
      fetch: second.fetch,
      waitUnitMs: 0,
    });
    const refused = await other.start('manual');
    const whileRunning = await runs();
    open();

    expect(refused).toEqual({ status: 'already_running' });
    expect(second.requests).toEqual([]);
    expect(whileRunning).toMatchObject([
      { trigger: 'scheduled', outcome: 'running' },
    ]);
    expect(await first.finished).toBe('failed');
    expect((await facts())['change']).toEqual([]);

    // The failed run has released the lock.
    expect((await collect(repositoryRoutes())).outcome).toBe('succeeded');
  });
});
