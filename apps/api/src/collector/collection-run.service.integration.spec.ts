import { generateKeyPairSync } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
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
import {
  type CollectionRunOptions,
  CollectionRunService,
  CollectorDisabledError,
} from './collection-run.service';
import { acquireRunLock, RUN_LOCK_KEY } from './run-lock';
import {
  createFixtureFetch,
  errorResponse,
  FIXTURE_INSTALLATION_TOKEN,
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

const INSTALLATION_ID = 7890123;
const REPO = '/repos/owner/name';
const ISSUES = `GET ${REPO}/issues`;

const deployRun = deployRunFixture(57);
const ciRun = deployRunFixture(80);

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
 * A repository with one change that has one AI finding, one deployment of that
 * change, one incident, and a report with two scenarios.
 */
function repositoryRoutes(): FixtureRoutes {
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
      traceabilityReportFixture(ciRun),
    ),
  };
}

/** A `fetch` that answers only once `open` is called. */
function gatedFetch(routes: FixtureRoutes) {
  const fixture = createFixtureFetch(routes);
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const fetch: typeof globalThis.fetch = async (input, init) => {
    await gate;
    return fixture.fetch(input, init);
  };
  return { fetch, open };
}

/**
 * A `fetch` that never answers, and fails when its signal aborts.
 *
 * @remarks
 * The throttling of `octokit` is shared by all clients of the process, so a
 * token request that never ends would block the next run.
 */
const hangingFetch: typeof globalThis.fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    const abort = (): void => reject(init?.signal?.reason);
    if (init?.signal?.aborted) {
      abort();
    }
    init?.signal?.addEventListener('abort', abort);
  });

// The throttling of `octokit` sets about 12 timers per request, and a timer of
// Windows takes about 15 ms: a run needs about 2 s there.
describe('CollectionRunService', { timeout: 20_000 }, () => {
  let database: TestDatabase;
  let config: AppConfig;
  /** The arguments of every call of the logger. */
  let logged: unknown[][];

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
    logged = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(
        (...args: unknown[]) => {
          logged.push(args);
        },
      );
    }
    await sql`truncate change, deployment, incident, acceptance_scenario,
      traceability_snapshot, collection_run restart identity cascade`.execute(
      database.db,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function service(options: CollectionRunOptions) {
    return new CollectionRunService(config, database.db, {
      waitUnitMs: 0,
      ...options,
    });
  }

  function serviceWith(
    routes: FixtureRoutes,
    options: CollectionRunOptions = {},
  ) {
    return service({ fetch: createFixtureFetch(routes).fetch, ...options });
  }

  /** Starts a run that must start. */
  async function started(
    subject: CollectionRunService,
    trigger: 'scheduled' | 'manual' = 'scheduled',
  ) {
    const start = await subject.start(trigger);
    if (start.status !== 'started') {
      throw new Error('The run did not start');
    }
    return start;
  }

  const runs = () =>
    database.db
      .selectFrom('collection_run')
      .selectAll()
      .orderBy('id')
      .execute();

  /** The content of all fact tables; the generated ID of a finding has no meaning. */
  async function facts() {
    const { db } = database;
    return {
      changes: await db.selectFrom('change').selectAll().execute(),
      rounds: await db.selectFrom('ai_review_round').selectAll().execute(),
      findings: await db
        .selectFrom('review_finding')
        .select(['pr_number', 'source', 'severity'])
        .execute(),
      deployments: await db.selectFrom('deployment').selectAll().execute(),
      commits: await db.selectFrom('deployment_commit').selectAll().execute(),
      incidents: await db.selectFrom('incident').selectAll().execute(),
      scenarios: await db
        .selectFrom('acceptance_scenario')
        .select('scenario_id')
        .orderBy('scenario_id')
        .execute(),
      snapshots: await db
        .selectFrom('traceability_snapshot')
        .selectAll()
        .execute(),
    };
  }

  /** Waits until a query that contains the text waits for a lock. */
  async function waitForBlockedQuery(text: string) {
    await vi.waitFor(
      async () => {
        const { rows } = await sql`select 1 from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
          and strpos(query, ${text}) > 0`.execute(database.db);
        expect(rows).toHaveLength(1);
      },
      { timeout: 8000 },
    );
  }

  /** Ends the connection that holds the lock of the collector. */
  async function terminateLockConnection() {
    await sql`select pg_terminate_backend(pid) from pg_locks
      where locktype = 'advisory' and objid = ${RUN_LOCK_KEY}
      and database =
        (select oid from pg_database where datname = current_database())`.execute(
      database.db,
    );
  }

  /** The lock is free again if it can be taken. */
  async function expectLockIsFree() {
    const lock = await acquireRunLock(database.url);
    expect(lock).not.toBeNull();
    await lock?.release();
  }

  describe('a run that succeeds', () => {
    it('writes all facts and records the run with its counts', async () => {
      const before = new Date();
      const { runId, finished } = await started(
        serviceWith(repositoryRoutes()),
        'manual',
      );

      await expect(finished).resolves.toBe('succeeded');

      const [run, ...others] = await runs();
      expect(others).toEqual([]);
      expect(run).toMatchObject({
        id: String(runId),
        trigger: 'manual',
        outcome: 'succeeded',
        item_counts: {
          changes: 1,
          aiReviewRounds: 1,
          findings: 1,
          deployments: 1,
          incidents: 1,
          scenarios: 2,
        },
        error_summary: null,
      });
      expect(run.started_at.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(run.finished_at?.getTime()).toBeGreaterThanOrEqual(
        run.started_at.getTime(),
      );
      await expect(facts()).resolves.toMatchObject({
        changes: [{ pr_number: 57, first_deployment_run_number: 57 }],
        rounds: [{ pr_number: 57, result_status: 'valid' }],
        findings: [{ pr_number: 57, source: 'ai', severity: 'low' }],
        deployments: [{ run_number: 57, record_status: 'valid' }],
        commits: [{ run_number: 57, sha: fixtureSha(57) }],
        incidents: [{ issue_number: 12, caused_by_run_number: 57 }],
        scenarios: [
          { scenario_id: '001/US1-AS1' },
          { scenario_id: '001/US1-AS2' },
        ],
        snapshots: [{ commit_sha: ciRun.head_sha, report_available: true }],
      });
      await expectLockIsFree();
    });

    it('uses the stored deployments and snapshot on the next run', async () => {
      const routes = repositoryRoutes();
      await (
        await started(serviceWith(routes))
      ).finished;
      const stored = await facts();

      const fixture = createFixtureFetch(routes);
      const next = await started(service({ fetch: fixture.fetch }));

      await expect(next.finished).resolves.toBe('succeeded');
      await expect(facts()).resolves.toEqual(stored);
      expect(
        fixture.requests.filter(({ url }) => url.pathname.includes('artifact')),
      ).toEqual([]);
      expect((await runs())[1].item_counts).toMatchObject({
        changes: 1,
        deployments: 0,
        scenarios: 0,
      });
    });

    it('deletes an incident whose issue is gone, keeps the rest, and stays so on the next run', async () => {
      const before = repositoryRoutes();
      await (
        await started(serviceWith(before))
      ).finished;
      const stored = await facts();
      expect(stored.incidents).toMatchObject([{ issue_number: 12 }]);

      // Issue 12 was deleted: the list no longer holds it, and GitHub answers
      // 410 when it is asked for by its number.
      const routes = {
        ...before,
        [ISSUES]: ok([]),
        [`GET ${REPO}/issues/12`]: errorResponse(410, 'This issue was deleted'),
      };
      const requested: string[][] = [];
      for (let run = 2; run <= 3; run++) {
        const fixture = createFixtureFetch(routes);
        const next = await started(service({ fetch: fixture.fetch }));

        await expect(next.finished).resolves.toBe('succeeded');
        // The deployment that the incident named stays (data-model.md
        // `deployment`).
        await expect(facts()).resolves.toEqual({ ...stored, incidents: [] });
        requested.push(
          fixture.requests
            .map(({ url }) => url.pathname)
            .filter((path) => path.startsWith(`${REPO}/issues`)),
        );
      }
      // A deleted incident is not stored, so the next run does not ask again.
      expect(requested).toEqual([
        [`${REPO}/issues`, `${REPO}/issues/12`],
        [`${REPO}/issues`],
      ]);
    });

    it('is recorded as running, and writes no facts, while it fetches', async () => {
      const { fetch, open } = gatedFetch(repositoryRoutes());
      const { finished } = await started(service({ fetch }));

      expect((await runs())[0]).toMatchObject({
        outcome: 'running',
        finished_at: null,
        item_counts: null,
      });
      expect((await facts()).changes).toEqual([]);

      open();
      await expect(finished).resolves.toBe('succeeded');
    });
  });

  describe('overlapping runs', () => {
    it('refuses a run while another one is in progress, and records none', async () => {
      const { fetch, open } = gatedFetch(repositoryRoutes());
      const { finished } = await started(service({ fetch }));

      // Another instance of the service, as in a second container.
      await expect(
        serviceWith(repositoryRoutes()).start('manual'),
      ).resolves.toEqual({ status: 'already_running' });
      expect(await runs()).toHaveLength(1);

      open();
      await finished;
      const next = await started(serviceWith(repositoryRoutes()));
      await expect(next.finished).resolves.toBe('succeeded');
    });

    it('starts only one of two runs that are requested at the same time', async () => {
      const { fetch, open } = gatedFetch(repositoryRoutes());
      const subject = service({ fetch });
      const starts = await Promise.all([
        subject.start('scheduled'),
        subject.start('manual'),
      ]);
      open();

      expect(starts.map(({ status }) => status).sort()).toEqual([
        'already_running',
        'started',
      ]);
      for (const start of starts) {
        if (start.status === 'started') {
          await start.finished;
        }
      }
    });

    it('marks a running row of a crashed process as failed', async () => {
      await database.db
        .insertInto('collection_run')
        .values({
          trigger: 'scheduled',
          started_at: new Date('2026-12-01T12:00:00Z'),
          outcome: 'running',
        })
        .execute();

      await (
        await started(serviceWith(repositoryRoutes()))
      ).finished;

      expect(await runs()).toMatchObject([
        {
          outcome: 'failed',
          finished_at: expect.any(Date),
          error_summary: 'The run was interrupted before it ended',
        },
        { outcome: 'succeeded' },
      ]);
    });
  });

  it('does not mark another run as failed if it loses the lock while it starts', async () => {
    const { db } = database;
    const tableLock = await db.startTransaction().execute();
    await sql`lock table collection_run in exclusive mode`.execute(tableLock);
    const start = serviceWith(repositoryRoutes()).start('scheduled');
    const refused = expect(start).rejects.toThrow();
    try {
      // The start has the lock and waits for the table.
      await waitForBlockedQuery('update "collection_run"');
      await terminateLockConnection();
      // Another process takes the lock over and records its run.
      await tableLock
        .insertInto('collection_run')
        .values({
          trigger: 'manual',
          started_at: new Date(),
          outcome: 'running',
        })
        .execute();
    } finally {
      await tableLock.commit().execute();
    }

    await refused;
    expect(await runs()).toMatchObject([
      { trigger: 'manual', outcome: 'running' },
    ]);
  });

  describe('a run that fails', () => {
    /** Collects once, so that there is data to keep. */
    async function collectOnce() {
      await (
        await started(serviceWith(repositoryRoutes()))
      ).finished;
      return facts();
    }

    it('keeps the stored data if GitHub answers a request with an error', async () => {
      const stored = await collectOnce();
      const { finished } = await started(
        serviceWith({
          ...repositoryRoutes(),
          [ISSUES]: errorResponse(403, 'Fixture response text'),
        }),
      );

      await expect(finished).resolves.toBe('failed');

      await expect(facts()).resolves.toEqual(stored);
      expect((await runs())[1]).toMatchObject({
        outcome: 'failed',
        finished_at: expect.any(Date),
        item_counts: null,
        error_summary:
          'GitHubRequestError: GitHub answered a request with status 403; caused by HttpError',
      });
      await expectLockIsFree();
    });

    it('says so if GitHub does not answer', async () => {
      const { finished } = await started(
        serviceWith({ ...repositoryRoutes(), [ISSUES]: networkError() }),
      );

      await expect(finished).resolves.toBe('failed');
      expect((await runs())[0].error_summary).toMatch(
        /^GitHubRequestError: A request to GitHub got no response; /,
      );
    });

    it('rolls back everything if a later write step fails', async () => {
      // Another deployment has the unique run ID of the fetched one.
      await database.db
        .insertInto('deployment')
        .values({
          run_number: 1,
          run_id: deployRun.id,
          sha: fixtureSha(1),
          deployed_at: new Date('2026-12-20T12:00:00Z'),
          record_status: 'valid',
          type: 'planned',
          resolves_incident_number: null,
        })
        .execute();
      const stored = await facts();

      const { finished } = await started(serviceWith(repositoryRoutes()));

      await expect(finished).resolves.toBe('failed');
      await expect(facts()).resolves.toEqual(stored);
      expect((await runs())[0]).toMatchObject({
        outcome: 'failed',
        item_counts: null,
        error_summary: 'error (code 23505)',
      });
      await expectLockIsFree();
    });

    it('rolls back if the run was marked as ended in the meantime', async () => {
      const { fetch, open } = gatedFetch(repositoryRoutes());
      const { finished } = await started(service({ fetch }));
      await database.db
        .updateTable('collection_run')
        .set({
          outcome: 'failed',
          finished_at: new Date(),
          error_summary: 'Marked by the next run',
        })
        .execute();
      open();

      await expect(finished).resolves.toBe('failed');
      expect((await facts()).changes).toEqual([]);
      expect((await runs())[0].error_summary).toBe('Marked by the next run');
    });

    it('ends at the time limit while GitHub does not answer', async () => {
      const { finished } = await started(
        service({ fetch: hangingFetch, timeLimitMs: 50 }),
      );

      await expect(finished).resolves.toBe('failed');
      expect((await runs())[0].error_summary).toBe(
        'CollectionTimeoutError: The run did not end within its time limit',
      );
      await expectLockIsFree();
    });

    it('ends at the time limit while several statements of the write are slow', async () => {
      const { db } = database;
      const timeLimitMs = 6000;
      /** Waits until a statement of the run waits for a lock of the table. */
      const runWaitsFor = (table: string) =>
        vi.waitFor(
          async () => {
            const { rows } = await sql`select 1 from pg_locks
              where not granted and relation = ${table}::regclass`.execute(db);
            expect(rows).toHaveLength(1);
          },
          { timeout: timeLimitMs },
        );
      const changeLock = await db.startTransaction().execute();
      const incidentLock = await db.startTransaction().execute();
      try {
        await sql`lock table change in exclusive mode`.execute(changeLock);
        await sql`lock table incident in exclusive mode`.execute(incidentLock);
        const { finished } = await started(
          serviceWith(repositoryRoutes(), { timeLimitMs }),
        );
        // The first statement ends one second before the limit, the next one
        // never: the limit holds for both together.
        await runWaitsFor('change');
        const [{ started_at }] = await runs();
        await delay(started_at.getTime() + timeLimitMs - 1000 - Date.now());
        await changeLock.rollback().execute();
        await runWaitsFor('incident');

        await expect(finished).resolves.toBe('failed');
        const [run] = await runs();
        const durationMs =
          Number(run.finished_at?.getTime()) - run.started_at.getTime();
        expect(durationMs).toBeGreaterThanOrEqual(timeLimitMs - 100);
        expect(durationMs).toBeLessThan(timeLimitMs + 1000);
        expect(run.error_summary).toBe(
          'CollectionTimeoutError: The run did not end within its time limit',
        );
      } finally {
        if (!changeLock.isRolledBack) {
          await changeLock.rollback().execute();
        }
        await incidentLock.rollback().execute();
      }

      expect((await facts()).changes).toEqual([]);
      await expectLockIsFree();
    });

    it('ends at the time limit while the update to succeeded is blocked', async () => {
      const { fetch, open } = gatedFetch(repositoryRoutes());
      const { finished } = await started(service({ fetch, timeLimitMs: 5000 }));
      const rowLock = await database.db.startTransaction().execute();
      try {
        await rowLock
          .selectFrom('collection_run')
          .select('id')
          .forUpdate()
          .execute();
        open();
        await waitForBlockedQuery('"item_counts" =');
        // At the limit it is cancelled, and the run records its failure.
        await waitForBlockedQuery('"error_summary" =');
      } finally {
        await rowLock.rollback().execute();
      }

      await expect(finished).resolves.toBe('failed');
      expect((await facts()).changes).toEqual([]);
      expect((await runs())[0].error_summary).toBe(
        'CollectionTimeoutError: The run did not end within its time limit',
      );
    });

    it('ends if the connection of the lock is lost', async () => {
      const { finished } = await started(service({ fetch: hangingFetch }));
      await terminateLockConnection();

      await expect(finished).resolves.toBe('failed');
      expect((await runs())[0].error_summary).toBe(
        'RunLockLostError: The connection that holds the run lock was lost; caused by error (code 57P01)',
      );
    });

    it('keeps credentials and response texts out of the logs and the summary', async () => {
      const { finished } = await started(
        serviceWith({
          ...repositoryRoutes(),
          [ISSUES]: errorResponse(
            422,
            `Fixture response text ${FIXTURE_INSTALLATION_TOKEN}`,
          ),
        }),
      );
      await finished;

      const summaries = (await runs()).map((run) => run.error_summary);
      for (const text of [JSON.stringify(summaries), JSON.stringify(logged)]) {
        expect(text).toContain('status 422');
        expect(text).not.toContain('Fixture response text');
        expect(text).not.toContain(FIXTURE_INSTALLATION_TOKEN);
        expect(text).not.toContain('PRIVATE KEY');
      }
    });
  });

  it('does not run if the collector is switched off', async () => {
    const subject = new CollectionRunService(
      { ...config, collector: { enabled: false } },
      database.db,
    );

    await expect(subject.start('manual')).rejects.toThrow(
      CollectorDisabledError,
    );
    expect(await runs()).toEqual([]);
  });
});
