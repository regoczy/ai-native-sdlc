import { generateKeyPairSync } from 'node:crypto';
import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { APP_OPTIONS, configureApp } from '../app';
import { AppModule } from '../app.module';
import { SESSION_COOKIE_NAME, SessionService } from '../auth/session.service';
import {
  type CollectionRunOutcome,
  CollectionRunService,
} from '../collector/collection-run.service';
import {
  createFixtureFetch,
  type FixtureRoutes,
  installationTokenRoute,
  ok,
} from '../collector/testing/fixture-fetch';
import {
  artifactArchiveFixture,
  deploymentRecordFixture,
  deployRunFixture,
} from '../collector/testing/fixtures/deployments';
import { incidentFixture } from '../collector/testing/fixtures/issues';
import {
  commitFixture,
  FIXTURE_AGENT_ACCOUNT_ID,
  fixtureSha,
  pullRequestFixture,
} from '../collector/testing/fixtures/pull-requests';
import {
  aiReviewFixture,
  FIXTURE_AI_REVIEWER_ACCOUNT_ID,
  resultBlockFixture,
} from '../collector/testing/fixtures/reviews';
import { traceabilityReportFixture } from '../collector/testing/fixtures/traceability';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { createTestDatabase, type TestDatabase } from '../db/testing';

/** A key made for the test run, so that no key is stored in the repository. */
const { privateKey: PRIVATE_KEY } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const INSTALLATION_ID = 7890123;
const REPO = '/repos/owner/name';

const [MAINTAINER_ID] = TEST_CONFIG.signIn.maintainerGithubUserIds;

/** The time of the request: after everything in the fixture repository. */
const REQUESTED_AT = new Date('2026-12-10T12:00:00Z');

/** The time at which GitHub answers, and so the time at which the run ends. */
const ANSWERED_AT = new Date('2026-12-10T12:01:30Z');

/** The ID that the run gets; no other number of the test is the same. */
const RUN_ID = 41;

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

/** The body of an AI review with the given number of findings. */
function reviewBody(findings: number): string {
  return resultBlockFixture(
    Array.from({ length: findings }, (_, index) => ({
      title: `Fixture finding ${index + 1}`,
      severity: 'low',
    })),
  );
}

/**
 * A repository with another number of items of every kind, so that no count
 * can stand in for another one: see {@link ITEM_COUNTS}.
 */
function repositoryRoutes(): FixtureRoutes {
  const deployRun = deployRunFixture(57);
  const ciRun = deployRunFixture(80);
  return {
    ...installationTokenRoute(INSTALLATION_ID),
    [`GET ${REPO}/pulls`]: ok([pullRequestFixture(1), pullRequestFixture(2)]),
    [`GET ${REPO}/pulls/1/commits`]: ok([commitFixture()]),
    [`GET ${REPO}/pulls/1/reviews`]: ok([
      aiReviewFixture(101, { commit_id: fixtureSha(11), body: reviewBody(3) }),
      aiReviewFixture(102, { commit_id: fixtureSha(12), body: reviewBody(1) }),
    ]),
    [`GET ${REPO}/pulls/2/commits`]: ok([commitFixture()]),
    [`GET ${REPO}/pulls/2/reviews`]: ok([
      aiReviewFixture(103, { commit_id: fixtureSha(21), body: reviewBody(2) }),
    ]),
    [`GET ${REPO}/issues`]: ok(
      [501, 502, 503, 504].map((n) => incidentFixture(n)),
    ),
    [`GET ${REPO}/actions/workflows/deploy.yml/runs`]: ok({
      total_count: 1,
      workflow_runs: [deployRun],
    }),
    [`GET ${REPO}/commits`]: ok([{ sha: fixtureSha(57) }]),
    ...artifactRoutes(
      deployRun.id,
      'deployment-record',
      deploymentRecordFixture(deployRun),
    ),
    [`GET ${REPO}/actions/workflows/ci.yml/runs`]: ok({
      total_count: 1,
      workflow_runs: [ciRun],
    }),
    ...artifactRoutes(
      ciRun.id,
      'traceability-report',
      traceabilityReportFixture(ciRun, {
        scenarios: [1, 2, 3, 4, 5].map((n) => ({
          id: `001/US1-AS${n}`,
          spec: '001',
          tests: [],
        })),
      }),
    ),
  };
}

/** What {@link repositoryRoutes} holds, counted by hand. */
const ITEM_COUNTS = {
  deployments: 1,
  changes: 2,
  aiReviewRounds: 3,
  incidents: 4,
  scenarios: 5,
  findings: 6,
};

// The run sends 14 requests, and a request takes about 0.2 s on Windows (see
// collection-run.service.integration.spec.ts).
describe('manual refresh', { timeout: 20_000 }, () => {
  let database: TestDatabase;
  let app: INestApplication;
  let runs: CollectionRunService;
  /** Lets GitHub answer; until then, a run that has started cannot end. */
  let answer: () => void;

  beforeAll(async () => {
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    // Only the clock: the timers of the GitHub client and of `pg` stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(REQUESTED_AT);

    database = await createTestDatabase();
    await sql`alter table collection_run
      alter column id restart with ${sql.lit(RUN_ID)}`.execute(database.db);
    const github = createFixtureFetch(repositoryRoutes());
    const config: AppConfig = { ...TEST_CONFIG, databaseUrl: database.url };
    const gate = new Promise<void>((resolve) => {
      answer = resolve;
    });
    runs = new CollectionRunService(
      {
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
      },
      database.db,
      {
        waitUnitMs: 0,
        fetch: async (input, init) => {
          await gate;
          return github.fetch(input, init);
        },
      },
    );
    vi.spyOn(runs, 'start');
    // Only the service has the collector switched on: the scheduler of the
    // application must start no run of its own.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(CollectionRunService)
      .useValue(runs)
      .compile();
    app = moduleRef.createNestApplication({ ...APP_OPTIONS, logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    // A test that failed early leaves a run behind that still waits.
    await finishRuns();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await app.close();
    await database.destroy();
  });

  /**
   * Lets GitHub answer and waits until the started runs have ended.
   *
   * @returns How each of them ended.
   */
  async function finishRuns(): Promise<CollectionRunOutcome[]> {
    answer();
    const outcomes: CollectionRunOutcome[] = [];
    for (const { value } of vi.mocked(runs.start).mock.results) {
      const start = await value;
      if (start.status === 'started') {
        outcomes.push(await start.finished);
      }
    }
    return outcomes;
  }

  /** All stored collection runs, with every column. */
  function storedRuns() {
    return database.db.selectFrom('collection_run').selectAll().execute();
  }

  it('001/US3-AS3 records a manual refresh started by the maintainer', async () => {
    const session = await app.get(SessionService).create(MAINTAINER_ID);

    const response = await request(app.getHttpServer())
      .post('/api/admin/collection-runs')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${session}`)
      .set('Origin', new URL(TEST_CONFIG.publicBaseUrl).origin);

    expect(response.status).toBe(202);
    expect(response.body).toEqual({ runId: RUN_ID });

    // The answer came before the end of the run: GitHub has not answered yet.
    // PostgreSQL returns a `bigint` as text.
    const started = {
      id: String(RUN_ID),
      trigger: 'manual',
      started_at: REQUESTED_AT,
      error_summary: null,
    };
    expect(await storedRuns()).toEqual([
      { ...started, finished_at: null, outcome: 'running', item_counts: null },
    ]);

    vi.setSystemTime(ANSWERED_AT);
    expect(await finishRuns()).toEqual(['succeeded']);

    expect(await storedRuns()).toEqual([
      {
        ...started,
        finished_at: ANSWERED_AT,
        outcome: 'succeeded',
        item_counts: ITEM_COUNTS,
      },
    ]);
    // One record of the action, and none of the end of the run.
    expect(
      await database.db.selectFrom('audit_record').selectAll().execute(),
    ).toEqual([
      {
        id: '1',
        occurred_at: REQUESTED_AT,
        action: 'collection.trigger',
        actor: `maintainer:${MAINTAINER_ID}`,
        outcome: 'allowed',
        detail: String(RUN_ID),
      },
    ]);
  });
});
