import { sessionResponseSchema } from '@ai-native-sdlc/contracts';
import { Controller, Get, type INestApplication, Res } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { decodeJwt, SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../app';
import { AppModule } from '../app.module';
import { APP_CONFIG } from '../config/config.module';
import { TEST_CONFIG } from '../config/testing';
import {
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  SessionService,
} from './session.service';

const GITHUB_USER_ID = 2001;
const NOT_AUTHENTICATED = { authenticated: false, expiresAt: null };

type CookieWriter = {
  cookie(name: string, value: string, options: object): unknown;
};

/** Sets the session cookie, so that the test sees the header of Express. */
@Controller('test-session-cookie')
class SessionCookieController {
  @Get()
  set(@Res({ passthrough: true }) response: CookieWriter): void {
    response.cookie(SESSION_COOKIE_NAME, 'token', SESSION_COOKIE_OPTIONS);
  }
}

describe('GET /api/auth/session', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [SessionCookieController],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(TEST_CONFIG)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  /** Requests the endpoint, with `cookie` as the value of the session cookie. */
  function getSession(cookie?: string): request.Test {
    const test = request(app.getHttpServer()).get('/api/auth/session');
    return cookie === undefined
      ? test
      : test.set('Cookie', `${SESSION_COOKIE_NAME}=${cookie}`);
  }

  it('says that nobody is signed in without a cookie', async () => {
    const response = await getSession().expect(200);

    expect(response.body).toEqual(NOT_AUTHENTICATED);
    expect(sessionResponseSchema.parse(response.body)).toEqual(response.body);
  });

  it('returns the expiry of the token and no identity', async () => {
    const token = await app.get(SessionService).create(GITHUB_USER_ID);
    const expiresAt = new Date((decodeJwt(token).exp ?? 0) * 1000);

    const response = await getSession(token).expect(200);

    // The exact body: a further field, such as the user ID, fails the test.
    expect(response.body).toEqual({
      authenticated: true,
      expiresAt: expiresAt.toISOString(),
    });
    expect(sessionResponseSchema.parse(response.body)).toEqual(response.body);
  });

  it('says that nobody is signed in for an expired token', async () => {
    const token = await new SignJWT()
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(GITHUB_USER_ID))
      .setExpirationTime('1 second ago')
      .sign(new TextEncoder().encode(TEST_CONFIG.signIn.sessionSecret));

    await getSession(token).expect(200).expect(NOT_AUTHENTICATED);
  });

  // `cookie-parser` turns a value that starts with `j:` into an object.
  it.each(['not-a-token', 'a.b.c', '%', 'j:{"sub":"2001"}'])(
    'says that nobody is signed in for the malformed cookie %s',
    async (cookie) => {
      await getSession(cookie).expect(200).expect(NOT_AUTHENTICATED);
    },
  );

  it('is not kept by a cache, with and without a session', async () => {
    const token = await app.get(SessionService).create(GITHUB_USER_ID);

    await getSession().expect('Cache-Control', 'no-store');
    await getSession(token).expect('Cache-Control', 'no-store');
  });

  it('has a cookie with the attributes of research.md R1', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/test-session-cookie')
      .expect(200);

    const [cookie, ...others] = response.get('Set-Cookie') ?? [];
    expect(others).toEqual([]);
    const attributes = (cookie ?? '')
      .split('; ')
      .filter((attribute) => !attribute.startsWith('Expires='));
    expect(attributes.sort()).toEqual([
      'HttpOnly',
      'Max-Age=1800',
      'Path=/',
      'SameSite=Lax',
      'Secure',
      '__Host-session=token',
    ]);
  });
});
