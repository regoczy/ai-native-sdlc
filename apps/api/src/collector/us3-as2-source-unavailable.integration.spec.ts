import { generateKeyPairSync } from 'node:crypto';
import {
  dashboardResponseSchema,
  type DashboardResponse,
  WINDOW_DAYS,
} from '@ai-native-sdlc/contracts';
import type { INestApplication } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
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
import { configureApp } from '../app';
import { AppModule } from '../app.module';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { createTestDatabase, type TestDatabase } from '../db/testing';
import { CollectionRunService } from './collection-run.service';
import {
  createFixtureFetch,
  errorResponse,
  type FixtureResponse,
  type FixtureRoutes,
  installationTokenRoute,
  networkError,
  ok,
} from './testing/fixture-fetch';
import {
  artifactArchiveFixture,
  deploymentRecordFixture,
  deployRunFixture,
} from './testing/fixtures/deployments';
import {
  incidentBodyFixture,
  incidentFixture,
} from './testing/fixtures/issues';
import {
  commitFixture,
  FIXTURE_ACCOUNTS,
  FIXTURE_AGENT_ACCOUNT_ID,
  fixtureSha,
  pullRequestFixture,
} from './testing/fixtures/pull-requests';
import { FIXTURE_AI_REVIEWER_ACCOUNT_ID } from './testing/fixtures/reviews';
import { traceabilityReportFixture } from './testing/fixtures/traceability';

/** A key made for the test run, so that no key is stored in the repository. */
const { privateKey: PRIVATE_KEY } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const INSTALLATION_ID = 7890123;
const REPO = '/repos/owner/name';

const REFRESH_INTERVAL_MINUTES = 60;

/**
 * The time of the successful run.
 *
 * @remarks
 * The third run after it is on the next UTC day. The first change of the
 * repository is on the first day of the 30-day window that ends here, so a
 * window that ends at the time of the request would lose it.
 */
const COLLECTED_AT = new Date('2026-12-14T21:30:00Z');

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

/**
 * A repository with as many changes and deployments as a metric needs to have
 * a value.
 *
 * @remarks
 * On each day from 2026-11-15 to 2026-11-19, the agent merges one change (1 to
 * 5), and the deployment with the same number brings it to production 4 hours
 * after its first commit. Deployment 2 causes incident 500.
 */
function repositoryRoutes(): FixtureRoutes {
  const days = [1, 2, 3, 4, 5].map((number) => {
    const date = `2026-11-${14 + number}`;
    return {
      number,
      date,
      deployRun: deployRunFixture(number, {
        created_at: `${date}T10:00:00Z`,
        updated_at: `${date}T10:30:00Z`,
      }),
    };
  });
  const ciRun = deployRunFixture(80);

  return {
    ...installationTokenRoute(INSTALLATION_ID),
    [`GET ${REPO}/pulls`]: ok(
      days.map(({ number, date }) =>
        pullRequestFixture(number, {
          user: FIXTURE_ACCOUNTS.agent,
          created_at: `${date}T07:00:00Z`,
          merged_at: `${date}T09:00:00Z`,
          updated_at: `${date}T09:00:00Z`,
        }),
      ),
    ),
    ...Object.fromEntries(
      days.flatMap(({ number, date }) => [
        [
          `GET ${REPO}/pulls/${number}/commits`,
          ok([
            commitFixture(
              'feat: change something\n\nAssisted-by: fixture-agent; workflow=v3',
              `${date}T06:20:00Z`,
            ),
          ]),
        ],
        [`GET ${REPO}/pulls/${number}/reviews`, ok([])],
      ]),
    ),
    [`GET ${REPO}/issues`]: ok([
      incidentFixture(500, {
        body: incidentBodyFixture('deploy-2'),
        created_at: '2026-11-16T12:00:00Z',
      }),
    ]),
    [`GET ${REPO}/actions/workflows/deploy.yml/runs`]: ok({
      total_count: days.length,
      workflow_runs: days.map(({ deployRun }) => deployRun).reverse(),
    }),
    // The first deployment has no earlier one to compare with.
    [`GET ${REPO}/commits`]: ok([{ sha: fixtureSha(1) }]),
    ...Object.fromEntries(
      days
        .slice(1)
        .map(({ number }) => [
          `GET ${REPO}/compare/${fixtureSha(number - 1)}...${fixtureSha(number)}`,
          ok({ commits: [{ sha: fixtureSha(number) }] }),
        ]),
    ),
    ...Object.assign(
      {},
      ...days.map(({ date, deployRun }) =>
        artifactRoutes(
          deployRun.id,
          'deployment-record',
          deploymentRecordFixture(deployRun, {
            deployedAt: `${date}T10:20:00Z`,
          }),
        ),
      ),
    ),
    [`GET ${REPO}/actions/workflows/ci.yml/runs`]: ok({
      total_count: 1,
      workflow_runs: [ciRun],
    }),
    ...artifactRoutes(
      ciRun.id,
      'traceability-report',
      traceabilityReportFixture(ciRun),
    ),
  };
}

/** The same repository while GitHub is unavailable: every request fails. */
function unavailableRoutes(failure: FixtureResponse): FixtureRoutes {
  return Object.fromEntries(
    Object.keys(repositoryRoutes()).map((route) => [route, failure]),
  );
}

// The first run sends about 30 requests, and a request takes about 0.2 s on
// Windows (see collection-run.service.integration.spec.ts).
describe('unavailable source', { timeout: 60_000 }, () => {
  let database: TestDatabase;
  let app: INestApplication;
  let collectorConfig: AppConfig;

  beforeAll(async () => {
    database = await createTestDatabase();
    // The application only serves the dashboard: with its collector switched
    // off, its scheduler starts no run of its own.
    const config: AppConfig = {
      ...TEST_CONFIG,
      databaseUrl: database.url,
      collectIntervalMinutes: REFRESH_INTERVAL_MINUTES,
    };
    collectorConfig = {
      ...config,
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
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await database.destroy();
  });

  beforeEach(() => {
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    // Only the clock: the timers of the GitHub client and of `pg` stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(COLLECTED_AT);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Does one scheduled run and returns how it ended. */
  async function collect(routes: FixtureRoutes) {
    const service = new CollectionRunService(collectorConfig, database.db, {
      fetch: createFixtureFetch(routes).fetch,
      waitUnitMs: 0,
    });
    const start = await service.start('scheduled');
    if (start.status !== 'started') {
      throw new Error('The run did not start');
    }
    return start.finished;
  }

  /** The answers of `GET /api/v1/dashboard` for every window, each a `200`. */
  async function getDashboards(): Promise<DashboardResponse[]> {
    const answers = [];
    for (const days of WINDOW_DAYS) {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/dashboard?window=${days}`)
        .expect(200);
      answers.push(dashboardResponseSchema.parse(response.body));
    }
    return answers;
  }

  it('001/US3-AS2 keeps the last collected data and reports it as stale when the source is unavailable', async () => {
    expect(await collect(repositoryRoutes())).toBe('succeeded');
    const collected = await getDashboards();

    // The comparison below proves something only if there are values to lose.
    const last30Days = collected.find(({ meta }) => meta.window.days === 30);
    expect(last30Days).toMatchObject({
      meta: { asOf: COLLECTED_AT.toISOString(), stale: false },
      delivery: {
        changeLeadTime: { value: 4, sampleSize: 5 },
        changeFailRate: { value: 1 / 5, sampleSize: 5 },
      },
      aiWorkflow: { aiAssistedShare: { value: 1, count: 5 } },
      traceability: {
        scenarioCoverage: { uncoveredScenarioIds: ['001/US1-AS2'] },
      },
    });

    // The outage lasts for three scheduled runs. At the second one, the data is
    // exactly twice the interval old, which is not older than that.
    const noAnswer = networkError();
    const serverError = errorResponse(503, 'Fixture response text');
    for (const { intervals, failure, stale } of [
      { intervals: 1, failure: noAnswer, stale: false },
      { intervals: 2, failure: serverError, stale: false },
      { intervals: 3, failure: noAnswer, stale: true },
    ]) {
      vi.setSystemTime(
        COLLECTED_AT.getTime() + intervals * REFRESH_INTERVAL_MINUTES * 60_000,
      );
      expect(await collect(unavailableRoutes(failure))).toBe('failed');

      // Everything but `stale` is as after the successful run, also `asOf`.
      expect(await getDashboards()).toEqual(
        collected.map(({ meta, ...values }) => ({
          meta: { ...meta, stale },
          ...values,
        })),
      );
    }

    const runs = await database.db
      .selectFrom('collection_run')
      .select(['outcome', 'error_summary'])
      .orderBy('id')
      .execute();
    expect(runs).toEqual([
      { outcome: 'succeeded', error_summary: null },
      {
        outcome: 'failed',
        error_summary: expect.stringContaining('got no response'),
      },
      {
        outcome: 'failed',
        error_summary: expect.stringContaining('status 503'),
      },
      {
        outcome: 'failed',
        error_summary: expect.stringContaining('got no response'),
      },
    ]);
  });
});
