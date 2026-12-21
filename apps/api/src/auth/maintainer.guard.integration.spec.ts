import {
  All,
  Controller,
  Get,
  type INestApplication,
  Logger,
  Module,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SignJWT } from 'jose';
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
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { createTestDatabase, type TestDatabase } from '../db/testing';
import { AuthModule } from './auth.module';
import { MaintainerGuard, type MaintainerRequest } from './maintainer.guard';
import { SESSION_COOKIE_NAME, SessionService } from './session.service';

const [MAINTAINER_ID] = TEST_CONFIG.signIn.maintainerGithubUserIds;
const ORIGIN = 'http://localhost:4200';

const LOGOUT = '/api/auth/logout';
const GUARDED = '/api/test-guarded';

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
const LOGGED_OUT = {
  action: 'auth.logout',
  actor: `maintainer:${MAINTAINER_ID}`,
  outcome: 'allowed',
  detail: null,
};

const UNAUTHORIZED = {
  error: {
    code: 'unauthorized',
    message: 'A valid maintainer session is required',
  },
};
const FORBIDDEN = {
  error: {
    code: 'forbidden',
    message: 'The Origin header must match the public base URL',
  },
};
const SERVER_ERROR = {
  error: { code: 'internal_server_error', message: 'Internal Server Error' },
};

/** The values of the `Origin` header that a changing request must not have. */
const WRONG_ORIGINS: ReadonlyArray<[string, string | string[] | undefined]> = [
  ['no', undefined],
  ['an empty', ''],
  ['a null', 'null'],
  ['a foreign', 'https://example.com'],
  ['another port in the', 'http://localhost:4201'],
  ['no port in the', 'http://localhost'],
  ['another scheme in the', 'https://localhost:4200'],
  ['upper case in the', 'http://LOCALHOST:4200'],
  ['a trailing slash in the', `${ORIGIN}/`],
  ['a longer host in the', `${ORIGIN}.example.com`],
  ['a repeated', [ORIGIN, ORIGIN]],
];

/** Stands for the maintainer endpoints of another module. */
@Controller('test-guarded')
@UseGuards(MaintainerGuard)
class GuardedController {
  @Get('with-parameter')
  withParameter(@Query('limit', ParseIntPipe) limit: number) {
    return { limit };
  }

  @All()
  maintainer(@Req() guarded: MaintainerRequest) {
    return { githubUserId: guarded.maintainer.githubUserId };
  }
}

/** Imports only what the documentation of the guard names. */
@Module({ imports: [AuthModule], controllers: [GuardedController] })
class GuardedModule {}

describe('maintainer guard and sign-out', () => {
  let database: TestDatabase;
  let app: INestApplication;
  let session: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, GuardedModule],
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
    method: 'get' | 'head' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    values: { cookie?: string; origin?: string | string[] } = {},
  ): request.Test {
    const { cookie, origin } = { cookie: session, origin: ORIGIN, ...values };
    const test = request(app.getHttpServer())[method](path);
    if (cookie !== undefined) {
      test.set('Cookie', `${SESSION_COOKIE_NAME}=${cookie}`);
    }
    if (origin !== undefined) {
      // The types of supertest do not know a repeated header.
      test.set('Origin', origin as string);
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

  /** A token of the maintainer that expires at `expiry`, signed with `secret`. */
  function token(expiry: string, secret: string): Promise<string> {
    return new SignJWT()
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(MAINTAINER_ID))
      .setExpirationTime(expiry)
      .sign(new TextEncoder().encode(secret));
  }

  function expectSessionCleared(response: request.Response): void {
    expect(response.get('Set-Cookie')).toEqual([
      [
        `${SESSION_COOKIE_NAME}=`,
        'Path=/',
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
      ].join('; '),
    ]);
  }

  describe('POST /api/auth/logout', () => {
    it('signs the maintainer out and records it', async () => {
      const response = await send('post', LOGOUT)
        .expect(204)
        .expect('Cache-Control', 'no-store');

      expect(response.text).toBe('');
      expectSessionCleared(response);
      expect(await storedRecords()).toEqual([LOGGED_OUT]);
    });

    it('refuses and records a request without a session', async () => {
      const response = await send('post', LOGOUT, { cookie: undefined })
        .expect(401)
        .expect('Cache-Control', 'no-store')
        .expect(UNAUTHORIZED);

      expect(response.get('Set-Cookie')).toBeUndefined();
      expect(await storedRecords()).toEqual([NO_SESSION]);
    });

    it.each(WRONG_ORIGINS)(
      'refuses and records a request with %s origin and keeps the session',
      async (_case, origin) => {
        const response = await send('post', LOGOUT, { origin })
          .expect(403)
          .expect('Cache-Control', 'no-store')
          .expect(FORBIDDEN);

        expect(response.get('Set-Cookie')).toBeUndefined();
        expect(await storedRecords()).toEqual([INVALID_ORIGIN]);
      },
    );
  });

  describe('a guarded endpoint of another module', () => {
    it('gives the handler the ID of the maintainer and records nothing', async () => {
      await send('get', GUARDED)
        .expect(200)
        .expect('Cache-Control', 'no-store')
        .expect({ githubUserId: MAINTAINER_ID });

      expect(await storedRecords()).toEqual([]);
    });

    it.each(['get', 'head'] as const)(
      'needs no origin for %s',
      async (method) => {
        await send(method, GUARDED, { origin: undefined }).expect(200);

        expect(await storedRecords()).toEqual([]);
      },
    );

    it.each(['post', 'put', 'patch', 'delete'] as const)(
      'needs the origin for %s',
      async (method) => {
        await send(method, GUARDED, { origin: undefined }).expect(403);
        expect(await storedRecords()).toEqual([INVALID_ORIGIN]);

        await send(method, GUARDED).expect(200);
        expect(await storedRecords()).toEqual([INVALID_ORIGIN]);
      },
    );

    it.each<[string, () => Promise<string | undefined> | string | undefined]>([
      ['no', () => undefined],
      ['a malformed', () => 'not-a-token'],
      // `cookie-parser` turns the value into an object.
      ['an object as the', () => 'j:{"sub":"2001"}'],
      [
        'an expired',
        () => token('1 second ago', TEST_CONFIG.signIn.sessionSecret),
      ],
      [
        'a foreign',
        () => token('30 minutes', 'another-session-secret-with-enough-bytes'),
      ],
    ])('refuses and records a GET with %s session', async (_case, cookie) => {
      await send('get', GUARDED, { cookie: await cookie() })
        .expect(401)
        .expect('Cache-Control', 'no-store')
        .expect(UNAUTHORIZED);

      expect(await storedRecords()).toEqual([NO_SESSION]);
    });

    it('checks the session before the origin', async () => {
      await send('post', GUARDED, {
        cookie: undefined,
        origin: 'https://example.com',
      }).expect(401);

      expect(await storedRecords()).toEqual([NO_SESSION]);
    });

    it('checks the session before the parameters', async () => {
      const path = `${GUARDED}/with-parameter?limit=many`;

      await send('get', path, { cookie: undefined }).expect(401);
      expect(await storedRecords()).toEqual([NO_SESSION]);

      await send('get', path).expect(400);
      expect(await storedRecords()).toEqual([NO_SESSION]);
    });

    it('checks the session of a request with a malformed body', async () => {
      await send('post', GUARDED, { cookie: undefined })
        .set('Content-Type', 'application/json')
        .send('{')
        .expect(401);

      expect(await storedRecords()).toEqual([NO_SESSION]);
    });
  });

  describe('when the audit record cannot be stored', () => {
    beforeEach(async () => {
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      await sql`alter table audit_record rename to audit_record_away`.execute(
        database.db,
      );
    });

    afterEach(async () => {
      await sql`alter table audit_record_away rename to audit_record`.execute(
        database.db,
      );
    });

    it('signs the maintainer out and answers with an error', async () => {
      const response = await send('post', LOGOUT)
        .expect(500)
        .expect('Cache-Control', 'no-store')
        .expect(SERVER_ERROR);

      expectSessionCleared(response);
    });

    it.each([
      ['a session', { cookie: undefined }],
      ['the right origin', { origin: 'https://example.com' }],
    ])(
      'refuses a request without %s and answers with an error',
      async (_case, values) => {
        const handler = vi.spyOn(GuardedController.prototype, 'maintainer');

        await send('post', GUARDED, values).expect(500).expect(SERVER_ERROR);
        const response = await send('post', LOGOUT, values)
          .expect(500)
          .expect(SERVER_ERROR);

        expect(handler).not.toHaveBeenCalled();
        expect(response.get('Set-Cookie')).toBeUndefined();
      },
    );
  });
});
