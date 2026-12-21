import { generateKeyPairSync } from 'node:crypto';
import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { APP_OPTIONS, configureApp } from '../app';
import { AppModule } from '../app.module';
import { SESSION_COOKIE_NAME, SessionService } from '../auth/session.service';
import { CollectionRunService } from '../collector/collection-run.service';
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

const MAINTAINER_ID = 2001;
const ORIGIN = 'http://localhost:4200';

/** The time of every attempt. */
const ATTEMPTED_AT = new Date('2026-12-10T12:00:00Z');

/** A session lasts 30 minutes, so one from this time has just expired. */
const EXPIRED_SIGN_IN_AT = new Date('2026-12-10T11:30:00Z');

/** Every maintainer endpoint of contracts/dashboard-api.md, "Endpoints". */
const MAINTAINER_ENDPOINTS = [
  'GET /api/admin/audit-records',
  'GET /api/admin/collection-runs',
  'POST /api/admin/collection-runs',
  'POST /api/auth/logout',
];

/** One request that must be refused. */
interface Attempt {
  /** Names the attempt in the output of a failed test. */
  readonly name: string;
  readonly method: string;
  readonly path: string;
  readonly session?: string;
  readonly origin?: string;
  readonly status: 401 | 403;
}

/** What the audit record of a refused attempt holds, by the answer. */
const AUDIT_RECORDS = {
  401: {
    occurred_at: ATTEMPTED_AT,
    action: 'admin.access',
    actor: 'anonymous',
    outcome: 'refused',
    detail: 'no_session',
  },
  403: {
    occurred_at: ATTEMPTED_AT,
    action: 'admin.access',
    actor: 'maintainer:2001',
    outcome: 'refused',
    detail: 'invalid_origin',
  },
};

/** The part of the router of Express that lists the registered routes. */
interface ExpressApp {
  readonly router: {
    readonly stack: ReadonlyArray<{
      readonly route?: {
        readonly path: string;
        readonly methods: Readonly<Record<string, boolean>>;
      };
    }>;
  };
}

/**
 * The registered endpoints that must be for the maintainer only, sorted.
 *
 * @remarks
 * These are all endpoints under `/api/admin/`, and everywhere else those that
 * are no `GET`: what is public is read-only (FR-027). A new endpoint of this
 * kind makes the test fail until {@link MAINTAINER_ENDPOINTS} names it.
 */
function registeredMaintainerEndpoints(app: INestApplication): string[] {
  const { router } = app.getHttpAdapter().getInstance() as ExpressApp;
  return router.stack
    .flatMap(({ route }) =>
      route === undefined
        ? []
        : Object.keys(route.methods).map(
            (method) => `${method.toUpperCase()} ${route.path}`,
          ),
    )
    .filter(
      (endpoint) =>
        !endpoint.startsWith('GET ') || endpoint.startsWith('GET /api/admin/'),
    )
    .sort();
}

// The test sends 22 requests, one after the other.
describe('administrative attempts', { timeout: 20_000 }, () => {
  let database: TestDatabase;
  let app: INestApplication;
  let runs: CollectionRunService;

  beforeAll(async () => {
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    // Only the clock: the timers of `pg` stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(ATTEMPTED_AT);

    database = await createTestDatabase();
    const config: AppConfig = { ...TEST_CONFIG, databaseUrl: database.url };
    // The collector is switched on, so an attempt that is not refused starts a
    // run. Without an answer of GitHub, that run is stored and then fails.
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
        fetch: () => Promise.reject(new TypeError('fetch failed')),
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
    // A test that failed can leave a run behind that still uses the database.
    for (const { value } of vi.mocked(runs.start).mock.results) {
      const start = await value;
      if (start.status === 'started') {
        await start.finished;
      }
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
    await app.close();
    await database.destroy();
  });

  /**
   * The attempts: every endpoint with every kind of missing session, and every
   * `POST` of the signed-in maintainer with every kind of wrong origin.
   *
   * @remarks
   * Each attempt has one fault only. The sessions come from the same code and
   * differ in the time or in the secret, and the attempts that get `403` prove
   * that such a session is otherwise valid.
   */
  async function createAttempts(): Promise<Attempt[]> {
    const sessions = app.get(SessionService);
    const valid = await sessions.create(MAINTAINER_ID);
    const foreign = await new SessionService({
      signIn: {
        ...TEST_CONFIG.signIn,
        sessionSecret: 'another-session-secret-with-enough-bytes',
      },
    }).create(MAINTAINER_ID);
    vi.setSystemTime(EXPIRED_SIGN_IN_AT);
    const expired = await sessions.create(MAINTAINER_ID);
    vi.setSystemTime(ATTEMPTED_AT);

    const attempts: Attempt[] = [];
    for (const endpoint of MAINTAINER_ENDPOINTS) {
      const [method, path] = endpoint.split(' ');
      // The session is checked before the parameters: an invalid `limit` does
      // not turn the `401` into a `400` without an audit record.
      const paths = method === 'GET' ? [path, `${path}?limit=many`] : [path];
      for (const target of paths) {
        for (const [kind, session] of [
          ['no session', undefined],
          ['an expired session', expired],
          ['a session signed by another secret', foreign],
        ] as const) {
          attempts.push({
            name: `${method} ${target} with ${kind}`,
            method,
            path: target,
            session,
            origin: ORIGIN,
            status: 401,
          });
        }
      }
      if (method === 'POST') {
        for (const [kind, origin] of [
          ['no origin', undefined],
          ['a foreign origin', 'https://example.com'],
        ] as const) {
          attempts.push({
            name: `${endpoint} with ${kind}`,
            method,
            path,
            session: valid,
            origin,
            status: 403,
          });
        }
      }
    }
    return attempts;
  }

  /** Sends the request of an attempt. */
  function send({ method, path, session, origin }: Attempt): request.Test {
    const agent = request(app.getHttpServer());
    const test = method === 'POST' ? agent.post(path) : agent.get(path);
    if (session !== undefined) {
      test.set('Cookie', `${SESSION_COOKIE_NAME}=${session}`);
    }
    if (origin !== undefined) {
      test.set('Origin', origin);
    }
    return test;
  }

  it('001/US3-AS4 refuses and records administrative attempts without a session', async () => {
    expect(registeredMaintainerEndpoints(app)).toEqual(MAINTAINER_ENDPOINTS);
    const attempts = await createAttempts();
    // 6 paths with 3 kinds of missing session, 2 `POST`s with 2 wrong origins.
    expect(attempts).toHaveLength(22);

    const answers = [];
    for (const attempt of attempts) {
      const response = await send(attempt);
      answers.push({
        name: attempt.name,
        status: response.status,
        cookies: response.get('Set-Cookie'),
      });
    }

    // Soft, so that a failure shows the answers, the records, and the runs.
    // A refused sign-out clears no cookie.
    expect.soft(answers).toEqual(
      attempts.map(({ name, status }) => ({
        name,
        status,
        cookies: undefined,
      })),
    );
    // One record for each attempt, in the same order, and no other record.
    expect
      .soft(
        await database.db
          .selectFrom('audit_record')
          .select(['occurred_at', 'action', 'actor', 'outcome', 'detail'])
          .orderBy('id')
          .execute(),
      )
      .toEqual(attempts.map(({ status }) => AUDIT_RECORDS[status]));
    expect
      .soft(
        await database.db.selectFrom('collection_run').selectAll().execute(),
      )
      .toEqual([]);
  });
});
