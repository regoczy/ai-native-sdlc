import { generateKeyPairSync } from 'node:crypto';
import {
  dashboardResponseSchema,
  type DashboardResponse,
  WINDOW_DAYS,
  type WindowDays,
} from '@ai-native-sdlc/contracts';
import type { INestApplication } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'kysely';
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
  type FixtureRoutes,
  installationTokenRoute,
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
  type PullRequestFixture,
  pullRequestFixture,
} from './testing/fixtures/pull-requests';
import {
  aiReviewFixture,
  FIXTURE_AI_REVIEWER_ACCOUNT_ID,
  humanReviewFixture,
  resultBlockFixture,
  reviewCommentFixture,
} from './testing/fixtures/reviews';
import { traceabilityReportFixture } from './testing/fixtures/traceability';

/** A key made for the test run, so that no key is stored in the repository. */
const { privateKey: PRIVATE_KEY } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const INSTALLATION_ID = 7890123;
const REPO = '/repos/owner/name';

/** The start of the clock of the tests; all runs are on this UTC day. */
const CLOCK_START = new Date('2026-12-14T12:00:00Z');
const HOUR_MS = 60 * 60 * 1000;

/** The fields of a pull request that can change after its merge. */
type ChangedMarkers = Partial<
  Pick<PullRequestFixture, 'body' | 'labels' | 'updated_at'>
>;

/** The routes of the artifacts of a workflow run; no document is no artifact. */
function artifactRoutes(
  runId: number,
  name: string,
  document: object | null,
): FixtureRoutes {
  const list = `GET ${REPO}/actions/runs/${runId}/artifacts`;
  if (document === null) {
    return { [list]: ok({ total_count: 0, artifacts: [] }) };
  }
  return {
    [list]: ok({
      total_count: 1,
      artifacts: [{ id: runId, name, expired: false }],
    }),
    [`GET ${REPO}/actions/artifacts/${runId}/zip`]: ok(
      artifactArchiveFixture(`${name}.json`, JSON.stringify(document)),
    ),
  };
}

/**
 * A repository that fills every fact table and gives almost every metric a
 * value.
 *
 * @remarks
 * On each day from 2026-11-16 to 2026-11-20, the agent merges a change (101 to
 * 105) and a person merges one (201 to 205), and a deployment (1 to 5) brings
 * both to production. Change 102 fixes 101, and 202 reverts 201. Deployment 2
 * causes incident 500, which deployment 3 resolves. Bot change 302 is deployed
 * by deployment 6, which has no record, and change 301 awaits deployment.
 *
 * @param changed - What differs from this, by the number of the pull request.
 */
function repositoryRoutes(
  changed: Readonly<Record<number, ChangedMarkers>> = {},
): FixtureRoutes {
  const days = [1, 2, 3, 4, 5].map((run) => ({
    run,
    agentPr: 100 + run,
    personPr: 200 + run,
    date: `2026-11-${15 + run}`,
  }));
  const pullRequest = (
    number: number,
    date: string,
    mergeTime: string,
    overrides: Partial<PullRequestFixture>,
  ) =>
    pullRequestFixture(number, {
      created_at: `${date}T06:00:00Z`,
      merged_at: `${date}T${mergeTime}:00Z`,
      updated_at: `${date}T${mergeTime}:00Z`,
      ...overrides,
      ...changed[number],
    });
  const pullRequests = [
    pullRequest(301, '2026-12-12', '09:00', {}),
    pullRequest(302, '2026-12-11', '09:00', { user: FIXTURE_ACCOUNTS.bot }),
    ...days.flatMap(({ agentPr, personPr, date }) => [
      pullRequest(agentPr, date, '08:00', {
        user: FIXTURE_ACCOUNTS.agent,
        body: agentPr === 102 ? '001/US1\n\nFixes-change: #101' : '001/US1',
      }),
      pullRequest(personPr, date, '09:00', {}),
    ]),
  ];

  const commitMessage = (number: number) => {
    if (number === 202) {
      return `Revert a change\n\nThis reverts commit ${fixtureSha(201)}.`;
    }
    return number > 100 && number < 200
      ? 'feat: change something\n\nAssisted-by: fixture-agent; workflow=v2'
      : 'feat: change something';
  };
  const oneFinding = resultBlockFixture([
    { title: 'Fixture', severity: 'low', path: 'fixture/path.ts', line: 1 },
  ]);
  const reviews: Readonly<Record<number, readonly object[]>> = {
    101: [aiReviewFixture(1, { body: oneFinding })],
    // Two rounds, and a finding of a person after the first one.
    102: [
      aiReviewFixture(2, { body: oneFinding }),
      humanReviewFixture(3),
      aiReviewFixture(4, {
        commit_id: fixtureSha(2),
        submitted_at: '2026-12-09T11:00:00Z',
      }),
    ],
    103: [aiReviewFixture(5)],
    104: [aiReviewFixture(6)],
    105: [aiReviewFixture(7)],
    // A round without a readable result.
    201: [aiReviewFixture(8, { body: 'Fixture review text' })],
  };

  const deployRuns = [
    ...days.map(({ run, date }) =>
      deployRunFixture(run, {
        head_sha: fixtureSha(200 + run),
        created_at: `${date}T10:00:00Z`,
        updated_at: `${date}T10:30:00Z`,
      }),
    ),
    deployRunFixture(6, {
      head_sha: fixtureSha(302),
      created_at: '2026-12-11T10:00:00Z',
      updated_at: '2026-12-11T10:30:00Z',
    }),
  ];
  const ciRun = deployRunFixture(80);

  return {
    ...installationTokenRoute(INSTALLATION_ID),
    [`GET ${REPO}/pulls`]: ok(pullRequests),
    ...Object.fromEntries(
      pullRequests.flatMap(({ number }) => [
        [
          `GET ${REPO}/pulls/${number}/commits`,
          ok([commitFixture(commitMessage(number), '2026-11-15T07:00:00Z')]),
        ],
        [`GET ${REPO}/pulls/${number}/reviews`, ok(reviews[number] ?? [])],
      ]),
    ),
    [`GET ${REPO}/pulls/102/comments`]: ok([
      reviewCommentFixture(3),
      reviewCommentFixture(3),
    ]),
    [`GET ${REPO}/issues`]: ok([
      incidentFixture(500, {
        body: incidentBodyFixture('deploy-2'),
        created_at: '2026-11-17T12:00:00Z',
        closed_at: '2026-11-18T12:00:00Z',
        state: 'closed',
      }),
      // An open incident that names no deployment.
      incidentFixture(501, { body: incidentBodyFixture('unknown') }),
      incidentFixture(502, { labels: [] }),
    ]),
    [`GET ${REPO}/actions/workflows/deploy.yml/runs`]: ok({
      total_count: deployRuns.length,
      workflow_runs: [...deployRuns].reverse(),
    }),
    // The first deployment has no earlier one to compare with.
    [`GET ${REPO}/commits`]: ok([
      { sha: fixtureSha(201) },
      { sha: fixtureSha(101) },
    ]),
    ...Object.fromEntries(
      deployRuns.slice(1).map((run, index) => {
        const shas =
          run.run_number === 6
            ? [fixtureSha(302)]
            : [fixtureSha(100 + run.run_number), run.head_sha];
        return [
          `GET ${REPO}/compare/${deployRuns[index].head_sha}...${run.head_sha}`,
          ok({ commits: shas.map((sha) => ({ sha })) }),
        ];
      }),
    ),
    ...Object.assign(
      {},
      ...deployRuns.map((run) =>
        artifactRoutes(
          run.id,
          'deployment-record',
          run.run_number === 6
            ? null
            : deploymentRecordFixture(run, {
                deployedAt: run.created_at.replace('10:00', '10:20'),
                ...(run.run_number === 3
                  ? { type: 'unplanned', resolvesIncident: 500 }
                  : {}),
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
      traceabilityReportFixture(ciRun, {
        scenarios: [1, 2, 3, 4, 5].map((scenario) => ({
          id: `001/US1-AS${scenario}`,
          spec: '001',
          tests: scenario === 5 ? [] : [`covers scenario ${scenario}`],
        })),
      }),
    ),
  };
}

// The first run sends about 45 requests, and a request takes about 0.2 s on
// Windows (see collection-run.service.integration.spec.ts).
describe('repeated collection', { timeout: 60_000 }, () => {
  let database: TestDatabase;
  let app: INestApplication;
  let collectorConfig: AppConfig;
  /** The time of the current run. */
  let now = CLOCK_START;

  beforeAll(async () => {
    database = await createTestDatabase();
    // The application only serves the dashboard: with its collector switched
    // off, its scheduler starts no run of its own.
    const config: AppConfig = { ...TEST_CONFIG, databaseUrl: database.url };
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

  beforeEach(async () => {
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    await sql`truncate change, deployment, incident, acceptance_scenario,
      traceability_snapshot, collection_run restart identity cascade`.execute(
      database.db,
    );
    // Only the clock: the timers of the GitHub client and of `pg` stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    nextHour();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /**
   * Moves the clock to the next hour, as between two scheduled runs.
   *
   * @remarks
   * The clock never goes back, also not between the tests: the throttling of
   * `octokit` is shared by all clients of the process and would wait until the
   * time of its last request comes again.
   */
  function nextHour(): void {
    now = new Date(now.getTime() + HOUR_MS);
    vi.setSystemTime(now);
  }

  /** Does one collection run that must succeed. */
  async function collect(routes: FixtureRoutes): Promise<void> {
    const service = new CollectionRunService(collectorConfig, database.db, {
      fetch: createFixtureFetch(routes).fetch,
      waitUnitMs: 0,
    });
    const start = await service.start('scheduled');
    if (start.status !== 'started') {
      throw new Error('The run did not start');
    }
    expect(await start.finished).toBe('succeeded');
  }

  /**
   * The rows of every table of the schema, in a fixed order.
   *
   * @remarks
   * The tables come from the database, so that a later one is not forgotten.
   * Left out are `collection_run`, which gets one row per run, the tables of
   * the migrations, and the generated ID of a finding, which has no meaning.
   */
  async function storedRows(): Promise<Record<string, unknown[]>> {
    const { rows: tables } = await sql<{ name: string }>`
      select table_name as name from information_schema.tables
      where table_schema = 'public' and table_name <> 'collection_run'
        and table_name not like 'kysely%'
      order by table_name`.execute(database.db);
    const stored: Record<string, unknown[]> = {};
    for (const { name } of tables) {
      const row =
        name === 'review_finding' ? sql`to_jsonb(t) - 'id'` : sql`to_jsonb(t)`;
      const { rows } = await sql<{ row: unknown }>`
        select ${row} as row from ${sql.table(name)} as t order by 1`.execute(
        database.db,
      );
      stored[name] = rows.map((entry) => entry.row);
    }
    return stored;
  }

  /** The answer of `GET /api/v1/dashboard` for one window. */
  async function getDashboard(window: WindowDays): Promise<DashboardResponse> {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/dashboard?window=${window}`)
      .expect(200);
    return dashboardResponseSchema.parse(response.body);
  }

  /**
   * The answers for every window, without the finish time of the run: `asOf`
   * and the end of the window are the only values that a new run changes.
   */
  async function dashboardValues() {
    const finishTimes = new Set<string | null>();
    const answers = [];
    for (const days of WINDOW_DAYS) {
      const { meta, ...values } = await getDashboard(days);
      const { asOf, window, ...otherMeta } = meta;
      const { to, ...otherWindow } = window;
      finishTimes.add(asOf).add(to);
      answers.push({ meta: { ...otherMeta, window: otherWindow }, ...values });
    }
    return { finishTimes: [...finishTimes], answers };
  }

  it('leaves every table and every dashboard value unchanged over three runs (SC-005)', async () => {
    const routes = repositoryRoutes();
    await collect(routes);
    const stored = await storedRows();
    const { finishTimes, answers } = await dashboardValues();

    // The comparison proves something only if there is data to duplicate.
    const emptyTables = Object.keys(stored).filter(
      (table) => stored[table].length === 0,
    );
    expect(emptyTables).toEqual(['audit_record']);
    const { delivery, aiWorkflow, traceability, comparison } =
      await getDashboard(30);
    const withoutValue = Object.entries({
      ...delivery,
      ...aiWorkflow,
      ...traceability,
    }).filter(([, { value }]) => value === null);
    expect(withoutValue.map(([name]) => name)).toEqual([
      'failedDeploymentRecoveryTime',
    ]);
    expect(comparison).toMatchObject({
      changeLeadTime: { status: 'available' },
      followUpFixRate: { status: 'available' },
    });
    expect(finishTimes).toEqual([now.toISOString()]);

    for (let run = 2; run <= 3; run++) {
      nextHour();
      await collect(routes);

      expect(await storedRows()).toEqual(stored);
      expect(await dashboardValues()).toEqual({
        finishTimes: [now.toISOString()],
        answers,
      });
    }
  });

  it('picks up markers that changed after the merge on the next run (FR-018)', async () => {
    await collect(repositoryRoutes());
    const stored = await storedRows();
    const before = await getDashboard(30);

    nextHour();
    const updated_at = now.toISOString();
    await collect(
      repositoryRoutes({
        // Its `Fixes-change` line is removed.
        102: { body: '001/US1', updated_at },
        // It had no marker before.
        203: {
          body: '001/FR-018\n\nFixes-change: #102\nFixes-change: #103',
          labels: [{ name: 'ai-assisted' }],
          updated_at,
        },
      }),
    );

    const after = await storedRows();
    expect(stored['change_fix_link']).toEqual([
      { fixing_pr_number: 102, fixed_pr_number: 101, kind: 'fixes_change' },
      { fixing_pr_number: 202, fixed_pr_number: 201, kind: 'revert' },
    ]);
    expect(after['change_fix_link']).toHaveLength(3);
    expect(after['change_fix_link']).toEqual(
      expect.arrayContaining([
        { fixing_pr_number: 202, fixed_pr_number: 201, kind: 'revert' },
        { fixing_pr_number: 203, fixed_pr_number: 102, kind: 'fixes_change' },
        { fixing_pr_number: 203, fixed_pr_number: 103, kind: 'fixes_change' },
      ]),
    );
    const changeRow = (rows: typeof after, number: number) =>
      rows['change'].find(
        (row) => (row as { pr_number: number }).pr_number === number,
      );
    expect(changeRow(stored, 203)).toMatchObject({
      ai_assisted: false,
      spec_refs: [],
    });
    expect(changeRow(after, 203)).toMatchObject({
      ai_assisted: true,
      spec_refs: ['001/FR-018'],
      // The run keeps what it does not read from the pull request.
      first_deployment_run_number: 3,
    });
    expect(after['change']).toHaveLength(stored['change'].length);

    // 11 changes are not bot changes; the observation of 10 of them has ended.
    const current = await getDashboard(30);
    expect(before.aiWorkflow.aiAssistedShare.value).toBe(5 / 11);
    expect(current.aiWorkflow.aiAssistedShare.value).toBe(6 / 11);
    expect(before.traceability.specReferenceShare.value).toBe(5 / 11);
    expect(current.traceability.specReferenceShare.value).toBe(6 / 11);
    expect(before.aiWorkflow.followUpFixRate.value).toBe(2 / 10);
    expect(current.aiWorkflow.followUpFixRate.value).toBe(3 / 10);
  });
});
