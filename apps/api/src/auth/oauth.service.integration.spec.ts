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
import { configureApp } from '../app';
import { AppModule } from '../app.module';
import {
  createFixtureFetch,
  errorResponse,
  type FixtureFetch,
  type FixtureRoutes,
  networkError,
  ok,
} from '../collector/testing/fixture-fetch';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import { createTestDatabase, type TestDatabase } from '../db/testing';
import {
  OAUTH_OPTIONS,
  type OAuthOptions,
  STATE_COOKIE_NAME,
} from './oauth.service';
import { SESSION_COOKIE_NAME, SessionService } from './session.service';

const [MAINTAINER_ID] = TEST_CONFIG.signIn.maintainerGithubUserIds;
const OTHER_USER_ID = 583231;

const STATE = 'state-of-the-test';
const CODE = 'code-of-the-test';
const ACCESS_TOKEN = 'gho_accessTokenOfTheTest';

const EXCHANGE = 'POST /login/oauth/access_token';
const USER = 'GET /user';

const ACCESS_DENIED = '/admin?error=access_denied';

/** The answers of GitHub for a user who signs in. */
function signInRoutes(user: unknown): FixtureRoutes {
  return {
    [EXCHANGE]: ok({
      access_token: ACCESS_TOKEN,
      scope: '',
      token_type: 'bearer',
    }),
    [USER]: ok(user),
  };
}

/** A `fetch` that never answers, and fails when its signal aborts. */
const hangingFetch: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    const signal = init?.signal;
    signal?.addEventListener('abort', () => reject(signal.reason));
  });

describe('maintainer sign-in', () => {
  let database: TestDatabase;
  let app: INestApplication;
  let github: FixtureFetch;
  /** The options of the service, which reads them on every request. */
  const options: { -readonly [Key in keyof OAuthOptions]: OAuthOptions[Key] } =
    {};

  beforeAll(async () => {
    database = await createTestDatabase();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue({ ...TEST_CONFIG, databaseUrl: database.url })
      .overrideProvider(OAUTH_OPTIONS)
      .useValue(options)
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
    await sql`truncate audit_record`.execute(database.db);
    githubAnswers(signInRoutes({ id: MAINTAINER_ID, login: 'maintainer' }));
    delete options.timeLimitMs;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function githubAnswers(routes: FixtureRoutes): void {
    github = createFixtureFetch(routes);
    options.fetch = github.fetch;
  }

  /** Records what is logged instead of printing it. */
  function spyOnErrorLog() {
    return vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  }

  /** Requests the callback as a browser does that GitHub sends back. */
  function callback({
    query = `code=${CODE}&state=${STATE}`,
    cookie = `${STATE_COOKIE_NAME}=${STATE}`,
  }: { query?: string; cookie?: string } = {}): request.Test {
    return request(app.getHttpServer())
      .get(`/api/auth/callback?${query}`)
      .set('Cookie', cookie);
  }

  /** The value and the attributes of a cookie that a response sets. */
  function setCookie(response: request.Response, name: string) {
    const cookies = (response.get('Set-Cookie') ?? []).filter((cookie) =>
      cookie.startsWith(`${name}=`),
    );
    expect(cookies.length).toBeLessThanOrEqual(1);
    if (cookies[0] === undefined) {
      return undefined;
    }
    const [pair, ...attributes] = cookies[0].split('; ');
    return { value: pair.slice(name.length + 1), attributes };
  }

  /** Checks an answer that refuses the sign-in. */
  function expectRefused(response: request.Response): void {
    expect(response.status).toBe(302);
    expect(response.headers['location']).toBe(ACCESS_DENIED);
    expect(setCookie(response, SESSION_COOKIE_NAME)).toBeUndefined();
    expectStateCleared(response);
  }

  function expectStateCleared(response: request.Response): void {
    expect(setCookie(response, STATE_COOKIE_NAME)).toEqual({
      value: '',
      attributes: [
        'Path=/',
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
      ],
    });
  }

  /** The stored audit records without their IDs and times, oldest first. */
  function storedRecords() {
    return database.db
      .selectFrom('audit_record')
      .select(['action', 'actor', 'outcome', 'detail'])
      .orderBy('id')
      .execute();
  }

  function refused(actor: string, detail: string) {
    return { action: 'auth.login', actor, outcome: 'refused', detail };
  }

  describe('GET /api/auth/login', () => {
    it('redirects to GitHub with a state and without a scope', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/auth/login')
        .expect(302)
        .expect('Cache-Control', 'no-store');

      const location = new URL(response.headers['location']);
      expect(location.origin + location.pathname).toBe(
        'https://github.com/login/oauth/authorize',
      );
      const cookie = setCookie(response, STATE_COOKIE_NAME);
      // The exact parameters: a scope would fail the test.
      expect(Object.fromEntries(location.searchParams)).toEqual({
        client_id: TEST_CONFIG.signIn.githubOauthClientId,
        redirect_uri: 'http://localhost:4200/api/auth/callback',
        state: cookie?.value,
      });
    });

    it('keeps the state in a cookie for 10 minutes', async () => {
      const response = await request(app.getHttpServer()).get(
        '/api/auth/login',
      );

      const cookie = setCookie(response, STATE_COOKIE_NAME);
      // 32 random bytes in base64url.
      expect(cookie?.value).toMatch(/^[\w-]{43}$/);
      expect(
        cookie?.attributes.filter((text) => !text.startsWith('Expires=')),
      ).toEqual([
        'Max-Age=600',
        'Path=/',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
      ]);
    });

    it('uses a new state for every sign-in', async () => {
      const states = [];
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await request(app.getHttpServer()).get(
          '/api/auth/login',
        );
        states.push(setCookie(response, STATE_COOKIE_NAME)?.value);
      }

      expect(states[0]).not.toBe(states[1]);
    });
  });

  describe('GET /api/auth/callback', () => {
    it('signs a maintainer in and records it', async () => {
      const response = await callback()
        .expect(302)
        .expect('Location', '/admin')
        .expect('Cache-Control', 'no-store');

      const cookie = setCookie(response, SESSION_COOKIE_NAME);
      expect(
        cookie?.attributes.filter((text) => !text.startsWith('Expires=')),
      ).toEqual([
        'Max-Age=1800',
        'Path=/',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
      ]);
      expect(await app.get(SessionService).verify(cookie?.value)).toMatchObject(
        { githubUserId: MAINTAINER_ID },
      );
      expectStateCleared(response);
      expect(await storedRecords()).toEqual([
        {
          action: 'auth.login',
          actor: `maintainer:${MAINTAINER_ID}`,
          outcome: 'allowed',
          detail: null,
        },
      ]);
    });

    it('accepts the state that the login has set', async () => {
      const login = await request(app.getHttpServer()).get('/api/auth/login');
      const state = new URL(login.headers['location']).searchParams.get(
        'state',
      );
      const cookie = setCookie(login, STATE_COOKIE_NAME);

      await callback({
        query: `code=${CODE}&state=${state}`,
        cookie: `${STATE_COOKIE_NAME}=${cookie?.value}`,
      }).expect('Location', '/admin');
    });

    it('sends the code and the secret to GitHub only, then the token', async () => {
      await callback();

      expect(
        github.requests.map(({ method, url }) => `${method} ${url.href}`),
      ).toEqual([
        'POST https://github.com/login/oauth/access_token',
        'GET https://api.github.com/user',
      ]);
      const [exchange, user] = github.requests;
      expect(exchange.headers.get('accept')).toBe('application/json');
      expect(exchange.body).toEqual({
        client_id: TEST_CONFIG.signIn.githubOauthClientId,
        client_secret: TEST_CONFIG.signIn.githubOauthClientSecret,
        code: CODE,
        redirect_uri: 'http://localhost:4200/api/auth/callback',
      });
      expect(user.headers.get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
      expect(user.headers.get('user-agent')).toBeTruthy();
    });

    it('refuses and records a user who is not on the allowlist', async () => {
      githubAnswers(signInRoutes({ id: OTHER_USER_ID, login: 'someone' }));

      expectRefused(await callback());

      expect(await storedRecords()).toEqual([
        refused(`github:${OTHER_USER_ID}`, 'not_on_allowlist'),
      ]);
    });

    it.each([
      ['a different state', { query: `code=${CODE}&state=other` }],
      ['no state', { query: `code=${CODE}` }],
      ['no cookie', { cookie: '' }],
      [
        'an empty state and an empty cookie',
        { query: `code=${CODE}&state=`, cookie: `${STATE_COOKIE_NAME}=` },
      ],
      [
        'a repeated state',
        { query: `code=${CODE}&state=${STATE}&state=${STATE}` },
      ],
      [
        'a cookie that is parsed as an object',
        { cookie: `${STATE_COOKIE_NAME}=j:{"a":"b"}` },
      ],
    ])(
      'refuses a request with %s without asking GitHub',
      async (_case, values) => {
        expectRefused(await callback(values));

        expect(github.requests).toEqual([]);
        expect(await storedRecords()).toEqual([
          refused('anonymous', 'invalid_state'),
        ]);
      },
    );

    it.each([
      ['no code', `state=${STATE}`],
      ['an empty code', `code=&state=${STATE}`],
      ['a repeated code', `code=${CODE}&code=${CODE}&state=${STATE}`],
      // What GitHub sends when the user cancels.
      [
        'an error',
        `error=access_denied&error_description=The+user+denied&state=${STATE}`,
      ],
    ])(
      'refuses a request with %s and records no value of it',
      async (_case, query) => {
        expectRefused(await callback({ query }));

        expect(github.requests).toEqual([]);
        expect(await storedRecords()).toEqual([
          refused('anonymous', 'missing_code'),
        ]);
      },
    );

    it.each<[string, FixtureRoutes, string]>([
      [
        'the exchange is refused',
        // GitHub answers a wrong code with status 200.
        { [EXCHANGE]: ok({ error: 'bad_verification_code' }) },
        'code_exchange_failed',
      ],
      [
        'the exchange fails',
        { [EXCHANGE]: errorResponse(500, ACCESS_TOKEN) },
        'code_exchange_failed',
      ],
      [
        'the exchange gets no answer',
        { [EXCHANGE]: networkError() },
        'code_exchange_failed',
      ],
      [
        'the user request fails',
        { [USER]: errorResponse(401, ACCESS_TOKEN) },
        'user_request_failed',
      ],
      [
        'the user request gets no answer',
        { [USER]: networkError() },
        'user_request_failed',
      ],
      [
        'the answer to the exchange is not JSON',
        {
          [EXCHANGE]: ok(
            new TextEncoder().encode(`access_token=${ACCESS_TOKEN}`),
          ),
        },
        'code_exchange_failed',
      ],
      ...[undefined, null, String(MAINTAINER_ID), 0, -1, 1.5, 2 ** 53].map(
        (id): [string, FixtureRoutes, string] => [
          `the user ID is ${JSON.stringify(id)}`,
          { [USER]: ok({ id, login: 'maintainer' }) },
          'user_request_failed',
        ],
      ),
    ])(
      'refuses and records a sign-in when %s',
      async (_case, routes, detail) => {
        const logged = spyOnErrorLog();
        githubAnswers({ ...signInRoutes({ id: MAINTAINER_ID }), ...routes });

        expectRefused(await callback());

        expect(await storedRecords()).toEqual([refused('anonymous', detail)]);
        expect(logged).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(logged.mock.calls)).not.toMatch(
          new RegExp(
            [
              ACCESS_TOKEN,
              CODE,
              STATE,
              TEST_CONFIG.signIn.githubOauthClientSecret,
            ].join('|'),
          ),
        );
      },
    );

    it('does not follow a redirect with the credentials', async () => {
      const modes: unknown[] = [];
      options.fetch = (input, init) => {
        modes.push(init?.redirect);
        return github.fetch(input, init);
      };

      await callback();

      expect(modes).toEqual(['error', 'error']);
    });

    it('refuses a sign-in when GitHub does not answer in time', async () => {
      spyOnErrorLog();
      options.fetch = hangingFetch;
      options.timeLimitMs = 50;

      expectRefused(await callback());

      expect(await storedRecords()).toEqual([
        refused('anonymous', 'code_exchange_failed'),
      ]);
    });

    it('never redirects to a target of the request', async () => {
      const target = encodeURIComponent('https://example.com/');

      await callback({
        query: `code=${CODE}&state=${STATE}&redirect_uri=${target}&next=${target}`,
      }).expect('Location', '/admin');
    });

    describe('when the audit record cannot be stored', () => {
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

      it.each([
        ['a maintainer', MAINTAINER_ID, {}],
        ['a user who is not on the allowlist', OTHER_USER_ID, {}],
        ['a request without a state', MAINTAINER_ID, { query: '' }],
      ])(
        'gives no session to %s and logs the error',
        async (_case, id, values) => {
          const logged = spyOnErrorLog();
          githubAnswers(signInRoutes({ id }));

          expectRefused(await callback(values));

          expect(logged).toHaveBeenCalledTimes(1);
          // The code of PostgreSQL for a table that does not exist.
          expect(logged.mock.calls[0]?.[0]).toMatch(
            /^A sign-in could not be completed or recorded and is refused: .*42P01/,
          );
        },
      );
    });
  });
});
