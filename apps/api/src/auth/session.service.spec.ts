import { SignJWT, UnsecuredJWT, decodeJwt, decodeProtectedHeader } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_CONFIG } from '../config/testing';
import { SessionService } from './session.service';

const GITHUB_USER_ID = 2001;
const SIGNED_IN_AT = new Date('2026-12-21T10:00:00.400Z');
/** 30 minutes after the sign-in, in whole seconds as a JWT stores it. */
const EXPIRES_AT = new Date('2026-12-21T10:30:00.000Z');

const key = new TextEncoder().encode(TEST_CONFIG.signIn.sessionSecret);

/** A valid token that is not signed yet, for a test to change one part. */
function validJwt(alg = 'HS256'): SignJWT {
  return new SignJWT()
    .setProtectedHeader({ alg })
    .setSubject(String(GITHUB_USER_ID))
    .setIssuedAt()
    .setExpirationTime('30m');
}

describe('SessionService', () => {
  const service = new SessionService(TEST_CONFIG);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: SIGNED_IN_AT });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('verifies a token that it created', async () => {
    const token = await service.create(GITHUB_USER_ID);

    expect(await service.verify(token)).toEqual({
      githubUserId: GITHUB_USER_ID,
      expiresAt: EXPIRES_AT,
    });
  });

  it('signs with HS256 and stores only the user ID and the times', async () => {
    const token = await service.create(GITHUB_USER_ID);

    expect(decodeProtectedHeader(token)).toEqual({ alg: 'HS256' });
    expect(decodeJwt(token)).toEqual({
      sub: '2001',
      iat: EXPIRES_AT.getTime() / 1000 - 30 * 60,
      exp: EXPIRES_AT.getTime() / 1000,
    });
  });

  it('ends the session after 30 minutes', async () => {
    const token = await service.create(GITHUB_USER_ID);

    vi.setSystemTime(EXPIRES_AT.getTime() - 1);
    expect(await service.verify(token)).not.toBeNull();

    vi.setSystemTime(EXPIRES_AT);
    expect(await service.verify(token)).toBeNull();
  });

  it('refuses a token signed with another secret', async () => {
    const other = new SessionService({
      signIn: {
        ...TEST_CONFIG.signIn,
        sessionSecret: 'another-session-secret-with-enough-bytes',
      },
    });

    expect(await service.verify(await other.create(GITHUB_USER_ID))).toBeNull();
  });

  it('refuses a token with a changed payload', async () => {
    const [header, , signature] = (await service.create(GITHUB_USER_ID)).split(
      '.',
    );
    const payload = (await service.create(2002)).split('.')[1];

    expect(
      await service.verify([header, payload, signature].join('.')),
    ).toBeNull();
  });

  it('accepts only the algorithm HS256, also with the right secret', async () => {
    const hs512 = await validJwt('HS512').sign(key);
    const unsigned = new UnsecuredJWT()
      .setSubject(String(GITHUB_USER_ID))
      .setExpirationTime('30m')
      .encode();

    expect(await service.verify(await validJwt().sign(key))).not.toBeNull();
    expect(await service.verify(hs512)).toBeNull();
    expect(await service.verify(unsigned)).toBeNull();
  });

  it('refuses a signed token without an expiry', async () => {
    const token = await new SignJWT()
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(GITHUB_USER_ID))
      .sign(key);

    expect(await service.verify(token)).toBeNull();
  });

  it.each(['octocat', '', '0', '-1', '1.5', '9007199254740992'])(
    'refuses a signed token whose subject is not a user ID: "%s"',
    async (subject) => {
      const token = await validJwt().setSubject(subject).sign(key);

      expect(await service.verify(token)).toBeNull();
    },
  );

  it.each([undefined, null, '', 'not-a-token', 'a.b.c', '..', { sub: '2001' }])(
    'gives no session and no error for the cookie value %j',
    async (value) => {
      expect(await service.verify(value)).toBeNull();
    },
  );
});
