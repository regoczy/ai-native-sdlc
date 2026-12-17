import {
  dashboardResponseSchema,
  errorResponseSchema,
  type DashboardResponse,
} from '@ai-native-sdlc/contracts';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type Insertable, sql } from 'kysely';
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
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import type { CollectionRunTable, DeploymentTable } from '../db/tables';
import { FactsRepository } from './facts.repository';
import { createTestDatabase, type TestDatabase } from '../db/testing';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** A succeeded collection run that finished at `finishedAt`. */
function succeededRun(finishedAt: Date): Insertable<CollectionRunTable> {
  return {
    trigger: 'scheduled',
    started_at: new Date(finishedAt.getTime() - 60_000),
    finished_at: finishedAt,
    outcome: 'succeeded',
    item_counts: {
      changes: 0,
      aiReviewRounds: 0,
      findings: 0,
      deployments: 0,
      incidents: 0,
      scenarios: 0,
    },
    error_summary: null,
  };
}

/** A deployment with a valid record of a planned deployment. */
function deployment(
  runNumber: number,
  deployedAt: Date,
  overrides: Partial<Insertable<DeploymentTable>> = {},
): Insertable<DeploymentTable> {
  return {
    run_number: runNumber,
    run_id: 9_000_000 + runNumber,
    sha: `${runNumber}`.padStart(40, 'd'),
    deployed_at: deployedAt,
    record_status: 'valid',
    type: 'planned',
    resolves_incident_number: null,
    ...overrides,
  };
}

describe('GET /api/v1/dashboard', () => {
  let database: TestDatabase;
  let app: INestApplication;
  /** The finish time of the last succeeded run, set by {@link loadFacts}. */
  let asOf: Date;

  beforeAll(async () => {
    database = await createTestDatabase();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue({ ...TEST_CONFIG, databaseUrl: database.url })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await database.destroy();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    await sql`
      truncate change, deployment, incident, collection_run cascade
    `.execute(database.db);
  });

  /**
   * Loads a small history before `asOf`.
   *
   * @remarks
   * Deployments 1 to 6 are planned, one per day in the 6 days before `asOf`,
   * and each first deploys one change of a person. Deployment 3 caused
   * incident 500, which deployment 8 resolved 2 hours later. Deployment 7 is
   * 20 days old. Change 300 awaits deployment, and the bot change 301 was
   * deployed by deployment 1.
   *
   * @param runFinishedAt - The finish time of the succeeded collection run.
   */
  async function loadFacts(runFinishedAt: Date): Promise<void> {
    asOf = runFinishedAt;
    const daysBefore = (days: number) =>
      new Date(asOf.getTime() - days * DAY_MS);
    const incidentOpenedAt = daysBefore(3);
    const db = database.db;
    await db.insertInto('collection_run').values(succeededRun(asOf)).execute();
    await db
      .insertInto('deployment')
      .values([
        ...[1, 2, 3, 4, 5, 6].map((run) => deployment(run, daysBefore(run))),
        deployment(7, daysBefore(20)),
        deployment(8, new Date(incidentOpenedAt.getTime() + 2 * HOUR_MS), {
          type: 'unplanned',
          resolves_incident_number: 500,
        }),
      ])
      .execute();
    await db
      .insertInto('change')
      .values(
        [
          ...[1, 2, 3, 4, 5, 6].map((run) => ({
            prNumber: 100 + run,
            deployedBy: run,
            at: daysBefore(run),
            authorType: 'person' as const,
          })),
          {
            prNumber: 300,
            deployedBy: null,
            at: daysBefore(1),
            authorType: 'person' as const,
          },
          {
            prNumber: 301,
            deployedBy: 1,
            at: daysBefore(1),
            authorType: 'bot' as const,
          },
        ].map(({ prNumber, deployedBy, at, authorType }) => {
          const mergedAt = new Date(at.getTime() - HOUR_MS);
          return {
            pr_number: prNumber,
            opened_at: mergedAt,
            merged_at: mergedAt,
            first_commit_authored_at: new Date(at.getTime() - 3 * HOUR_MS),
            merge_commit_sha: `${prNumber}`.padStart(40, '0'),
            author_type: authorType,
            ai_assisted: false,
            workflow_version: null,
            spec_refs: [],
            first_deployment_run_number: deployedBy,
            source_updated_at: mergedAt,
          };
        }),
      )
      .execute();
    await db
      .insertInto('incident')
      .values({
        issue_number: 500,
        opened_at: incidentOpenedAt,
        closed_at: new Date(incidentOpenedAt.getTime() + 2 * HOUR_MS),
        caused_by_run_number: 3,
      })
      .execute();
  }

  /**
   * Requests the dashboard without a cookie, because the endpoint needs no
   * sign-in (FR-027), and validates the response against its schema.
   *
   * @param query - The query string, without `?`.
   */
  async function getDashboard(query = ''): Promise<DashboardResponse> {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/dashboard${query === '' ? '' : `?${query}`}`)
      .expect(200)
      .expect('Content-Type', /application\/json/);
    expect(response.headers['set-cookie']).toBeUndefined();
    return dashboardResponseSchema.parse(response.body);
  }

  it('answers the five delivery metrics of the last 30 days with their sample sizes', async () => {
    await loadFacts(new Date(Date.now() - 10 * 60_000));

    const { meta, delivery, context } = await getDashboard();

    expect(meta).toMatchObject({
      productName: TEST_CONFIG.productName,
      repository: TEST_CONFIG.githubRepository,
      timezone: 'UTC',
      asOf: asOf.toISOString(),
      stale: false,
      refreshIntervalMinutes: TEST_CONFIG.collectIntervalMinutes,
      minSampleSize: 5,
      window: { days: 30, to: asOf.toISOString() },
      bucket: 'day',
    });
    expect(delivery.deploymentFrequency).toMatchObject({
      status: 'ok',
      sampleSize: 8,
    });
    expect(delivery.changeLeadTime).toMatchObject({
      status: 'ok',
      value: 3,
      sampleSize: 6,
    });
    expect(delivery.changeFailRate).toMatchObject({
      status: 'ok',
      value: 1 / 8,
      sampleSize: 8,
    });
    expect(delivery.deploymentReworkRate).toMatchObject({
      status: 'ok',
      value: 1 / 8,
      sampleSize: 8,
    });
    expect(context).toEqual({
      botChangesExcluded: 1,
      awaitingDeployment: [300],
      openIncidents: 0,
    });
  });

  it('answers every metric and trend for the selected window', async () => {
    await loadFacts(new Date(Date.now() - 10 * 60_000));

    const week = await getDashboard('window=7');
    const quarter = await getDashboard('window=90');

    expect(week.meta.window.days).toBe(7);
    expect(week.meta.bucket).toBe('day');
    expect(week.delivery.deploymentFrequency.sampleSize).toBe(7);
    for (const metric of Object.values(week.delivery)) {
      expect(metric.trend).toHaveLength(7);
    }
    expect(quarter.meta.window.days).toBe(90);
    expect(quarter.meta.bucket).toBe('week');
    expect(quarter.delivery.deploymentFrequency.sampleSize).toBe(8);
    for (const metric of Object.values(quarter.delivery)) {
      expect(metric.trend).toHaveLength(13);
    }
  });

  it('flags a metric with a sample below 5 as insufficient data, without a value', async () => {
    await loadFacts(new Date(Date.now() - 10 * 60_000));

    const { delivery } = await getDashboard();

    expect(delivery.failedDeploymentRecoveryTime).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 1,
    });
  });

  it('answers the last collected data as stale once asOf is older than twice the refresh interval', async () => {
    const intervalMs = TEST_CONFIG.collectIntervalMinutes * 60_000;
    await loadFacts(new Date(Date.now() - 2 * intervalMs - 60_000));

    const { meta, delivery } = await getDashboard();

    expect(meta.asOf).toBe(asOf.toISOString());
    expect(meta.stale).toBe(true);
    expect(delivery.deploymentFrequency.sampleSize).toBe(8);
  });

  it('answers no data, ending the window at the request time, before the first succeeded run', async () => {
    await database.db
      .insertInto('deployment')
      .values(deployment(1, new Date(Date.now() - DAY_MS)))
      .execute();

    const before = Date.now();
    const { meta, delivery, context, dataQuality } = await getDashboard();
    const after = Date.now();

    expect(meta.asOf).toBeNull();
    expect(meta.stale).toBe(false);
    const to = Date.parse(meta.window.to);
    expect(to).toBeGreaterThanOrEqual(before);
    expect(to).toBeLessThanOrEqual(after);
    for (const metric of Object.values(delivery)) {
      expect(metric.status).toBe('no_data');
    }
    expect(context).toEqual({
      botChangesExcluded: 0,
      awaitingDeployment: [],
      openIncidents: 0,
    });
    expect(dataQuality).toEqual([]);
  });

  it.each([
    ['an unknown length', 'window=14'],
    ['an empty value', 'window='],
    ['a repeated parameter', 'window=7&window=30'],
  ])('answers 400 for %s', async (_case, query) => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/dashboard?${query}`)
      .expect(400);

    expect(errorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'bad_request', message: 'window must be 7, 30, or 90' },
    });
  });

  it('answers with an ETag and Cache-Control, and 304 for a matching If-None-Match', async () => {
    await loadFacts(new Date(Date.now() - 10 * 60_000));
    const server = app.getHttpServer();

    const first = await request(server).get('/api/v1/dashboard').expect(200);

    expect(first.headers['cache-control']).toBe('public, max-age=60');
    const etag = first.headers['etag'];
    expect(etag).toEqual(expect.any(String));
    const notModified = await request(server)
      .get('/api/v1/dashboard')
      .set('If-None-Match', etag as string)
      .expect(304);
    expect(notModified.headers['cache-control']).toBe('public, max-age=60');
  });

  it('answers 400 with Cache-Control no-store, so that no cache keeps the error', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/dashboard?window=14')
      .expect(400);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers 500 with Cache-Control no-store when the facts cannot be read', async () => {
    vi.spyOn(app.get(FactsRepository), 'read').mockRejectedValue(
      new Error('connect ECONNREFUSED'),
    );

    const response = await request(app.getHttpServer())
      .get('/api/v1/dashboard')
      .expect(500);

    expect(errorResponseSchema.parse(response.body).error.code).toBe(
      'internal_server_error',
    );
    expect(response.headers['cache-control']).toBe('no-store');
  });
});
