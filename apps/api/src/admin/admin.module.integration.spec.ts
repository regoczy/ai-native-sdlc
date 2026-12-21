import {
  Controller,
  Get,
  type INestApplication,
  Logger,
  Module,
  Req,
} from '@nestjs/common';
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
import type { MaintainerRequest } from '../auth/maintainer.guard';
import { SESSION_COOKIE_NAME, SessionService } from '../auth/session.service';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { createTestDatabase, type TestDatabase } from '../db/testing';

const [MAINTAINER_ID] = TEST_CONFIG.signIn.maintainerGithubUserIds;
const ORIGIN = new URL(TEST_CONFIG.publicBaseUrl).origin;

const NO_SESSION = {
  action: 'admin.access',
  actor: 'anonymous',
  outcome: 'refused',
  detail: 'no_session',
};
const INVALID_ORIGIN = {
  action: 'admin.access',
  actor: `maintainer:${MAINTAINER_ID}`,
  outcome: 'refused',
  detail: 'invalid_origin',
};

type Method = 'get' | 'head' | 'options' | 'post' | 'put' | 'patch' | 'delete';

/** Requests under `/api/admin` that no endpoint answers. */
const WITHOUT_ENDPOINT: ReadonlyArray<[Method, string]> = [
  // An unknown path.
  ['get', '/api/admin'],
  ['get', '/api/admin/'],
  ['get', '/api/admin/unknown'],
  ['get', '/api/admin/unknown/nested?limit=1'],
  ['get', '/api/admin/collection-runs/1'],
  ['get', '/API/Admin/unknown'],
  ['head', '/api/admin/unknown'],
  ['post', '/api/admin/unknown'],
  // A known path with a method that it does not have.
  ['options', '/api/admin/collection-runs'],
  ['put', '/api/admin/collection-runs'],
  ['patch', '/api/admin/collection-runs'],
  ['delete', '/api/admin/collection-runs'],
  ['post', '/api/admin/audit-records'],
];

/** Stands for a later controller under the same path, in another module. */
@Controller('admin')
class LaterController {
  @Get('later')
  later(@Req() { maintainer }: MaintainerRequest) {
    return { githubUserId: maintainer.githubUserId };
  }
}

@Module({ controllers: [LaterController] })
class LaterModule {}

// The endpoints themselves are tested in admin.controller.integration.spec.ts.
describe('requests under /api/admin', () => {
  let database: TestDatabase;
  let app: INestApplication;
  let session: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, LaterModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue({ ...TEST_CONFIG, databaseUrl: database.url })
      .compile();
    app = moduleRef.createNestApplication({ ...APP_OPTIONS, logger: false });
    configureApp(app);
    await app.init();
    session = await app.get(SessionService).create(MAINTAINER_ID);
  });

  afterAll(async () => {
    await app.close();
    await database.destroy();
  });

  beforeEach(async () => {
    await sql`truncate audit_record`.execute(database.db);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Sends a request, with a valid session and the right origin by default. */
  function send(
    method: Method,
    path: string,
    values: { cookie?: string; origin?: string } = {},
  ): request.Test {
    const { cookie, origin } = { cookie: session, origin: ORIGIN, ...values };
    const test = request(app.getHttpServer())[method](path);
    if (cookie !== undefined) {
      test.set('Cookie', `${SESSION_COOKIE_NAME}=${cookie}`);
    }
    if (origin !== undefined) {
      test.set('Origin', origin);
    }
    return test;
  }

  /** The stored audit records without their IDs and times, oldest first. */
  function storedRecords() {
    return database.db
      .selectFrom('audit_record')
      .select(['action', 'actor', 'outcome', 'detail'])
      .orderBy('id')
      .execute();
  }

  describe.each(WITHOUT_ENDPOINT)(
    '%s %s, without an endpoint',
    (method, path) => {
      it('is refused and recorded without a session', async () => {
        const response = await send(method, path, { cookie: undefined })
          .expect(401)
          .expect('Cache-Control', 'no-store');

        if (method !== 'head') {
          expect(response.body).toEqual({
            error: {
              code: 'unauthorized',
              message: 'A valid maintainer session is required',
            },
          });
        }
        expect(await storedRecords()).toEqual([NO_SESSION]);
      });

      it('is not found with a session, and not recorded', async () => {
        const response = await send(method, path)
          .expect(404)
          .expect('Cache-Control', 'no-store');

        if (method !== 'head') {
          expect(response.body).toEqual({
            error: {
              code: 'not_found',
              message: `Cannot ${method.toUpperCase()} ${path}`,
            },
          });
        }
        expect(await storedRecords()).toEqual([]);
      });

      if (method === 'get' || method === 'head') {
        it('needs no origin', async () => {
          await send(method, path, { origin: undefined }).expect(404);

          expect(await storedRecords()).toEqual([]);
        });
      } else {
        it('is refused and recorded with a wrong origin', async () => {
          await send(method, path, { origin: 'https://example.com' })
            .expect(403)
            .expect('Cache-Control', 'no-store')
            .expect({
              error: {
                code: 'forbidden',
                message: 'The Origin header must match the public base URL',
              },
            });

          expect(await storedRecords()).toEqual([INVALID_ORIGIN]);
        });
      }
    },
  );

  it('checks the session of a path that cannot be decoded', async () => {
    const path = '/api/admin/%zz';

    await send('get', path, { cookie: undefined }).expect(401);
    expect(await storedRecords()).toEqual([NO_SESSION]);

    // The answer of the whole API to such a path.
    await send('get', path)
      .expect(400)
      .expect({
        error: {
          code: 'bad_request',
          message: "Failed to decode param '%zz'",
        },
      });
    expect(await storedRecords()).toEqual([NO_SESSION]);
  });

  it('protects the endpoint of another controller without a change of it', async () => {
    await send('get', '/api/admin/later', { cookie: undefined }).expect(401);
    expect(await storedRecords()).toEqual([NO_SESSION]);

    await send('get', '/api/admin/later')
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({ githubUserId: MAINTAINER_ID });
    expect(await storedRecords()).toEqual([NO_SESSION]);
  });

  it.each(['/api/unknown', '/api/administration'])(
    'does not include %s',
    async (path) => {
      await send('get', path, { cookie: undefined }).expect(404);

      expect(await storedRecords()).toEqual([]);
    },
  );

  it('answers with an error if the refused request cannot be recorded', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    await sql`alter table audit_record rename to audit_record_away`.execute(
      database.db,
    );
    try {
      await send('get', '/api/admin/unknown', { cookie: undefined })
        .expect(500)
        .expect({
          error: {
            code: 'internal_server_error',
            message: 'Internal Server Error',
          },
        });
    } finally {
      await sql`alter table audit_record_away rename to audit_record`.execute(
        database.db,
      );
    }

    // The log names the whole path.
    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^GET \/api\/admin\/unknown failed: /),
        expect.anything(),
      ],
    ]);
  });
});
