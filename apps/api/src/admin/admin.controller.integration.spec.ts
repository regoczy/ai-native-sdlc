import { generateKeyPairSync } from 'node:crypto';
import {
  auditRecordListSchema,
  collectionRunListSchema,
  collectionRunStartedSchema,
} from '@ai-native-sdlc/contracts';
import { type INestApplication, Logger } from '@nestjs/common';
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
import { APP_OPTIONS, configureApp } from '../app';
import { AppModule } from '../app.module';
import { SESSION_COOKIE_NAME, SessionService } from '../auth/session.service';
import { CollectionRunService } from '../collector/collection-run.service';
import { acquireRunLock } from '../collector/run-lock';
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

const [MAINTAINER_ID] = TEST_CONFIG.signIn.maintainerGithubUserIds;
const RUNS = '/api/admin/collection-runs';
const RECORDS = '/api/admin/audit-records';

/** Stands for a credential in the message of a foreign error. */
const SECRET = 'fixture-credential';

const TRIGGER = {
  action: 'collection.trigger',
  actor: `maintainer:${MAINTAINER_ID}`,
};
const ALREADY_RUNNING = {
  ...TRIGGER,
  outcome: 'refused',
  detail: 'run_already_in_progress',
};
const DISABLED = {
  ...TRIGGER,
  outcome: 'refused',
  detail: 'collector_disabled',
};

const NOT_STARTED = {
  ...TRIGGER,
  outcome: 'allowed',
  detail: 'run_not_started',
};

/**
 * An error such as the one of a lock connection that cannot be opened, with a
 * credential in its message.
 */
function startError(): Error {
  return Object.assign(new Error(`connect failed for ${SECRET}`), {
    code: 'ECONNREFUSED',
  });
}

const SERVER_ERROR = {
  error: { code: 'internal_server_error', message: 'Internal Server Error' },
};

const ITEM_COUNTS = {
  changes: 42,
  aiReviewRounds: 61,
  findings: 88,
  deployments: 0,
  incidents: 2,
  scenarios: 18,
};

// The throttling of `octokit` sets about 12 timers per request, and a timer of
// Windows takes about 15 ms (see collection-run.service.integration.spec.ts).
describe('maintainer endpoints', { timeout: 20_000 }, () => {
  let database: TestDatabase;
  /** The application with a collector that is switched on. */
  let app: INestApplication;
  /** The application with a collector that is switched off. */
  let disabledApp: INestApplication;
  let runs: CollectionRunService;
  let session: string;
  /** Lets the requests to GitHub fail, which ends the run in progress. */
  let endRun: () => void;
  let gate: Promise<void>;
  /** The arguments of every call of the logger, by level. */
  let logged: Record<'log' | 'warn' | 'error', unknown[][]>;

  /** The application; with another collector service if one is given. */
  async function createApp(
    config: AppConfig,
    service?: CollectionRunService,
  ): Promise<INestApplication> {
    const builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config);
    if (service) {
      builder.overrideProvider(CollectionRunService).useValue(service);
    }
    const moduleRef = await builder.compile();
    const created = moduleRef.createNestApplication({
      ...APP_OPTIONS,
      logger: false,
    });
    configureApp(created);
    await created.init();
    return created;
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    const config: AppConfig = { ...TEST_CONFIG, databaseUrl: database.url };
    runs = new CollectionRunService(
      {
        ...config,
        collector: {
          enabled: true,
          githubAppId: 123456,
          githubAppInstallationId: 7890123,
          githubAppPrivateKey: PRIVATE_KEY,
          agentAccountId: 1001,
          aiReviewerAccountId: 1002,
          deployWorkflowFile: 'deploy.yml',
          ciWorkflowFile: 'ci.yml',
        },
      },
      database.db,
      {
        waitUnitMs: 0,
        fetch: async () => {
          await gate;
          throw new TypeError(`fetch failed for ${SECRET}`);
        },
      },
    );
    // Only the service has the collector switched on: the scheduler of the
    // application must start no run of its own.
    app = await createApp(config, runs);
    disabledApp = await createApp(config);
    session = await app.get(SessionService).create(MAINTAINER_ID);
  });

  afterAll(async () => {
    await app.close();
    await disabledApp.close();
    await database.destroy();
  });

  beforeEach(async () => {
    gate = new Promise((resolve) => {
      endRun = resolve;
    });
    logged = { log: [], warn: [], error: [] };
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(
        (...args: unknown[]) => {
          logged[level].push(args);
        },
      );
    }
    vi.spyOn(runs, 'start');
    await sql`truncate audit_record, collection_run restart identity`.execute(
      database.db,
    );
  });

  afterEach(async () => {
    await finishRuns();
    vi.restoreAllMocks();
  });

  /** Ends the runs that the test started and waits until the lock is free. */
  async function finishRuns(): Promise<void> {
    endRun();
    for (const { value } of vi.mocked(runs.start).mock.results) {
      const start = await value;
      if (start.status === 'started') {
        await start.finished;
      }
    }
  }

  /** Sends a request of the signed-in maintainer. */
  function send(
    method: 'get' | 'post',
    path: string,
    target: INestApplication = app,
  ): request.Test {
    return request(target.getHttpServer())
      [method](path)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${session}`)
      .set('Origin', new URL(TEST_CONFIG.publicBaseUrl).origin);
  }

  /** The stored audit records without their IDs and times, oldest first. */
  function storedRecords() {
    return database.db
      .selectFrom('audit_record')
      .select(['action', 'actor', 'outcome', 'detail'])
      .orderBy('id')
      .execute();
  }

  /** The stored collection runs, oldest first. */
  function storedRuns() {
    return database.db
      .selectFrom('collection_run')
      .select(['id', 'trigger', 'outcome'])
      .orderBy('id')
      .execute();
  }

  describe('POST /api/admin/collection-runs', () => {
    it('starts a manual run, answers before it ends, and records it', async () => {
      const response = await send('post', RUNS)
        .expect(202)
        .expect('Cache-Control', 'no-store');

      const { runId } = collectionRunStartedSchema.parse(response.body);
      expect(response.body).toEqual({ runId });
      expect(await storedRuns()).toEqual([
        { id: String(runId), trigger: 'manual', outcome: 'running' },
      ]);
      expect(await storedRecords()).toEqual([
        { ...TRIGGER, outcome: 'allowed', detail: String(runId) },
      ]);
    });

    it('refuses and records a refresh while a run is in progress', async () => {
      await send('post', RUNS).expect(202);

      await send('post', RUNS)
        .expect(409)
        .expect('Cache-Control', 'no-store')
        .expect({
          error: {
            code: 'conflict',
            message: 'A collection run is already in progress',
          },
        });

      expect(await storedRuns()).toHaveLength(1);
      expect(await storedRecords()).toEqual([
        { ...TRIGGER, outcome: 'allowed', detail: '1' },
        ALREADY_RUNNING,
      ]);
    });

    it('refuses and records a refresh while the collector is switched off', async () => {
      await send('post', RUNS, disabledApp)
        .expect(503)
        .expect('Cache-Control', 'no-store')
        .expect({
          error: {
            code: 'service_unavailable',
            message: 'Service Unavailable',
          },
        });

      expect(await storedRuns()).toEqual([]);
      expect(await storedRecords()).toEqual([DISABLED]);
      // An expected state: the log names it and holds no error.
      expect(logged.error).toEqual([]);
      expect(logged.warn).toEqual([
        [
          `POST ${RUNS} is unavailable: ServiceUnavailableException; caused by CollectorDisabledError: The collector is switched off`,
        ],
      ]);
    });

    it('answers with an error and records the refresh if the run cannot be started', async () => {
      vi.mocked(runs.start).mockRejectedValueOnce(startError());

      const response = await send('post', RUNS).expect(500);

      expect(response.body).toEqual(SERVER_ERROR);
      expect(await storedRuns()).toEqual([]);
      expect(await storedRecords()).toEqual([NOT_STARTED]);
      // The error of the start is the answer, and it is logged once.
      expect(logged.error).toEqual([
        [`POST ${RUNS} failed: Error (code ECONNREFUSED)`, expect.any(String)],
      ]);
      expect(JSON.stringify(logged)).not.toContain(SECRET);
      // The rejected start is no run that the cleanup could wait for.
      vi.mocked(runs.start).mockClear();
    });
  });

  describe('POST /api/admin/collection-runs when the audit record cannot be stored', () => {
    beforeEach(async () => {
      await sql`alter table audit_record rename to audit_record_away`.execute(
        database.db,
      );
    });

    afterEach(async () => {
      await sql`alter table audit_record_away rename to audit_record`.execute(
        database.db,
      );
    });

    it('answers with an error and lets the started run go on', async () => {
      await send('post', RUNS).expect(500).expect(SERVER_ERROR);

      expect(await storedRuns()).toEqual([
        { id: '1', trigger: 'manual', outcome: 'running' },
      ]);
      // The run goes on to its own end: here the failure of GitHub.
      await finishRuns();
      const { body } = await send('get', RUNS).expect(200);
      expect(body.items).toMatchObject([
        {
          id: 1,
          outcome: 'failed',
          errorSummary: expect.stringContaining('got no response'),
        },
      ]);
    });

    it('answers with an error while a run is in progress', async () => {
      const lock = await acquireRunLock(database.url);
      try {
        await send('post', RUNS).expect(500).expect(SERVER_ERROR);
      } finally {
        await lock?.release();
      }

      expect(await storedRuns()).toEqual([]);
    });

    it('answers with an error while the collector is switched off', async () => {
      await send('post', RUNS, disabledApp).expect(500).expect(SERVER_ERROR);

      expect(await storedRuns()).toEqual([]);
    });

    it('answers with an error and logs both errors if the run cannot be started', async () => {
      vi.mocked(runs.start).mockRejectedValueOnce(startError());

      await send('post', RUNS).expect(500).expect(SERVER_ERROR);

      expect(await storedRuns()).toEqual([]);
      // The answer reports the error of the record (42P01: the table is
      // missing); the error of the start is not hidden by it.
      expect(logged.error).toEqual([
        [
          'The manual collection run could not be started: Error (code ECONNREFUSED)',
          expect.any(String),
        ],
        [
          expect.stringMatching(new RegExp(`^POST ${RUNS} failed: .*42P01`)),
          expect.any(String),
        ],
      ]);
      expect(JSON.stringify(logged)).not.toContain(SECRET);
      vi.mocked(runs.start).mockClear();
    });
  });

  describe('GET /api/admin/collection-runs', () => {
    it('returns running, succeeded, and failed runs, newest first', async () => {
      await database.db
        .insertInto('collection_run')
        .values([
          {
            trigger: 'scheduled',
            started_at: new Date('2026-12-21T06:00:00Z'),
            finished_at: new Date('2026-12-21T06:00:09.250Z'),
            outcome: 'succeeded',
            item_counts: ITEM_COUNTS,
          },
          {
            trigger: 'scheduled',
            started_at: new Date('2026-12-21T07:00:00Z'),
            finished_at: new Date('2026-12-21T07:10:00Z'),
            outcome: 'failed',
            error_summary: 'GitHubRequestError: status 502',
          },
          {
            trigger: 'manual',
            started_at: new Date('2026-12-21T07:30:00Z'),
            outcome: 'running',
          },
        ])
        .execute();

      const { body } = await send('get', RUNS)
        .expect(200)
        .expect('Cache-Control', 'no-store');

      expect(body).toEqual({
        items: [
          {
            id: 3,
            trigger: 'manual',
            startedAt: '2026-12-21T07:30:00.000Z',
            finishedAt: null,
            outcome: 'running',
            itemCounts: null,
            errorSummary: null,
          },
          {
            id: 2,
            trigger: 'scheduled',
            startedAt: '2026-12-21T07:00:00.000Z',
            finishedAt: '2026-12-21T07:10:00.000Z',
            outcome: 'failed',
            itemCounts: null,
            errorSummary: 'GitHubRequestError: status 502',
          },
          {
            id: 1,
            trigger: 'scheduled',
            startedAt: '2026-12-21T06:00:00.000Z',
            finishedAt: '2026-12-21T06:00:09.250Z',
            outcome: 'succeeded',
            itemCounts: ITEM_COUNTS,
            errorSummary: null,
          },
        ],
      });
      expect(collectionRunListSchema.parse(body)).toEqual(body);
    });

    it('shows a manual run while it goes on and after it failed, without a credential', async () => {
      await send('post', RUNS).expect(202);
      const during = await send('get', RUNS).expect(200);
      expect(collectionRunListSchema.parse(during.body).items).toMatchObject([
        { id: 1, trigger: 'manual', outcome: 'running' },
      ]);

      await finishRuns();
      const after = await send('get', RUNS).expect(200);
      expect(collectionRunListSchema.parse(after.body).items).toMatchObject([
        { id: 1, trigger: 'manual', outcome: 'failed' },
      ]);
      expect(after.text + JSON.stringify(logged)).not.toContain(SECRET);
    });
  });

  describe('GET /api/admin/audit-records', () => {
    it('returns the records, newest first', async () => {
      await database.db
        .insertInto('audit_record')
        .values([
          {
            occurred_at: new Date('2026-12-21T07:29:00Z'),
            action: 'auth.login',
            actor: `maintainer:${MAINTAINER_ID}`,
            outcome: 'allowed',
          },
          {
            occurred_at: new Date('2026-12-21T07:30:00.500Z'),
            action: 'admin.access',
            actor: 'anonymous',
            outcome: 'refused',
            detail: 'no_session',
          },
        ])
        .execute();

      const { body } = await send('get', RECORDS)
        .expect(200)
        .expect('Cache-Control', 'no-store');

      expect(body).toEqual({
        items: [
          {
            id: 2,
            occurredAt: '2026-12-21T07:30:00.500Z',
            action: 'admin.access',
            actor: 'anonymous',
            outcome: 'refused',
            detail: 'no_session',
          },
          {
            id: 1,
            occurredAt: '2026-12-21T07:29:00.000Z',
            action: 'auth.login',
            actor: `maintainer:${MAINTAINER_ID}`,
            outcome: 'allowed',
            detail: null,
          },
        ],
      });
      expect(auditRecordListSchema.parse(body)).toEqual(body);
    });
  });

  describe.each([
    ['collection runs', RUNS],
    ['audit records', RECORDS],
  ])('the list of %s', (_name, path) => {
    /** Stores 201 runs and 201 records, one more than the highest limit. */
    async function storeMany(): Promise<void> {
      await sql`insert into collection_run (trigger, started_at, outcome, finished_at, error_summary)
        select 'scheduled', now(), 'failed', now(), 'Error' from generate_series(1, 201)`.execute(
        database.db,
      );
      await sql`insert into audit_record (occurred_at, action, actor, outcome)
        select now(), 'auth.logout', 'maintainer:2001', 'allowed' from generate_series(1, 201)`.execute(
        database.db,
      );
    }

    it('is empty without rows', async () => {
      await send('get', path).expect(200).expect({ items: [] });
    });

    it.each([
      ['', 50],
      ['?limit=1', 1],
      ['?limit=200', 200],
    ])('returns the newest entries for "%s"', async (query, count) => {
      await storeMany();

      const { body } = await send('get', `${path}${query}`).expect(200);

      expect(body.items.map(({ id }: { id: number }) => id)).toEqual(
        Array.from({ length: count }, (_, index) => 201 - index),
      );
    });

    it('records no read of the maintainer', async () => {
      await send('get', path).expect(200);

      expect(await storedRecords()).toEqual([]);
    });

    it.each(['0', '201', '-1', '1.5', '', 'many', '10&limit=20'])(
      'answers limit=%s with an error and records nothing',
      async (limit) => {
        await send('get', `${path}?limit=${limit}`)
          .expect(400)
          .expect('Cache-Control', 'no-store')
          .expect({
            error: {
              code: 'bad_request',
              message: 'limit must be a whole number from 1 to 200',
            },
          });

        expect(await storedRecords()).toEqual([]);
      },
    );
  });

  it.each([
    ['get', RUNS],
    ['get', `${RUNS}?limit=many`],
    ['get', RECORDS],
    ['get', `${RECORDS}?limit=many`],
    ['post', RUNS],
  ] as const)('refuses %s %s without a session', async (method, path) => {
    await send(method, path).unset('Cookie').expect(401);

    expect(runs.start).not.toHaveBeenCalled();
    expect(await storedRecords()).toEqual([
      {
        action: 'admin.access',
        actor: 'anonymous',
        outcome: 'refused',
        detail: 'no_session',
      },
    ]);
  });

  it('refuses a refresh from another origin', async () => {
    await send('post', RUNS).set('Origin', 'https://example.com').expect(403);

    expect(runs.start).not.toHaveBeenCalled();
    expect(await storedRecords()).toEqual([
      {
        action: 'admin.access',
        actor: `maintainer:${MAINTAINER_ID}`,
        outcome: 'refused',
        detail: 'invalid_origin',
      },
    ]);
  });
});
