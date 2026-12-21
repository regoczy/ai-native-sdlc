import { Inject, Injectable } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';

/** How long a session is valid, in seconds: 30 minutes (research.md R1). */
export const SESSION_LIFETIME_SECONDS = 30 * 60;

/**
 * The name of the session cookie.
 *
 * @remarks
 * With the prefix `__Host-` a browser accepts the cookie only if it is
 * `Secure`, has the path `/`, and names no domain, so another host cannot set
 * it.
 */
export const SESSION_COOKIE_NAME = '__Host-session';

/**
 * The attributes of the session cookie (research.md R1), as Express takes
 * them.
 *
 * @remarks
 * `maxAge` is in milliseconds. The cookie must also be cleared with these
 * attributes: a browser ignores a `__Host-` cookie without `Secure` and the
 * path `/`.
 */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: SESSION_LIFETIME_SECONDS * 1000,
} as const;

/** The only signature algorithm of a session token (research.md R1). */
const SESSION_ALGORITHM = 'HS256';

/** A valid maintainer session. */
export interface Session {
  /**
   * The numeric GitHub user ID of the maintainer, for the audit records.
   *
   * @remarks
   * It never leaves the server in a public response (FR-026).
   */
  readonly githubUserId: number;
  /** The end of the session: the expiry of its token. */
  readonly expiresAt: Date;
}

/**
 * Creates and verifies the token of a maintainer session (FR-024).
 *
 * @remarks
 * Design: research.md R1. The token is a JWT signed with HS256 and the session
 * secret. Its claims are `sub`, the numeric GitHub user ID as text, `iat`, and
 * `exp`. Nothing is stored on the server and a session is not renewed: it ends
 * 30 minutes after the sign-in.
 */
@Injectable()
export class SessionService {
  private readonly key: Uint8Array;

  /** @param config - The configuration, for the session secret. */
  constructor(@Inject(APP_CONFIG) config: Pick<AppConfig, 'signIn'>) {
    this.key = new TextEncoder().encode(config.signIn.sessionSecret);
  }

  /**
   * Creates the token of a new session, the value of the session cookie.
   *
   * @remarks
   * The caller has checked that the user is on the allowlist; the token is the
   * proof of that check.
   *
   * @param githubUserId - The numeric GitHub user ID of the maintainer.
   * @returns The signed token, valid for 30 minutes from now.
   */
  async create(githubUserId: number): Promise<string> {
    const issuedAt = Math.floor(Date.now() / 1000);
    return new SignJWT()
      .setProtectedHeader({ alg: SESSION_ALGORITHM })
      .setSubject(String(githubUserId))
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + SESSION_LIFETIME_SECONDS)
      .sign(this.key);
  }

  /**
   * Verifies the value of the session cookie.
   *
   * @remarks
   * The value comes from the client, so every failure means the same: no
   * session. The reason is neither thrown nor logged. The algorithm is fixed
   * here and not taken from the token.
   *
   * @param token - The cookie value. Not always a string: it is missing
   * without a cookie, and `cookie-parser` turns a value that starts with `j:`
   * into an object.
   * @returns The session, or `null` if the token is missing, malformed,
   * expired, or not signed with the session secret.
   */
  async verify(token: unknown): Promise<Session | null> {
    if (typeof token !== 'string') {
      return null;
    }
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [SESSION_ALGORITHM],
        requiredClaims: ['sub', 'exp'],
      });
      const githubUserId = Number(payload.sub);
      if (
        payload.exp === undefined ||
        !Number.isSafeInteger(githubUserId) ||
        githubUserId < 1
      ) {
        return null;
      }
      return { githubUserId, expiresAt: new Date(payload.exp * 1000) };
    } catch {
      return null;
    }
  }
}
