import type { SessionResponse } from '@ai-native-sdlc/contracts';
import { Controller, Get, Header, Query, Req, Res } from '@nestjs/common';
import {
  OAuthService,
  STATE_COOKIE_NAME,
  STATE_COOKIE_OPTIONS,
} from './oauth.service';
import {
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  SessionService,
} from './session.service';

/**
 * Where the browser goes after a sign-in: always the maintainer page, never a
 * target from the request.
 */
const SIGNED_IN_PATH = '/admin';
const ACCESS_DENIED_PATH = '/admin?error=access_denied';

/** The part of the request that the controller reads, set by `cookie-parser`. */
type RequestWithCookies = {
  readonly cookies: Readonly<Record<string, unknown>>;
};

/** The part of the Express response that the controller uses. */
type RedirectResponse = {
  cookie(name: string, value: string, options: object): unknown;
  clearCookie(name: string, options: object): unknown;
  /** Answers with `302`. */
  redirect(url: string): void;
};

/**
 * The endpoints of the maintainer sign-in, `/api/auth/*`.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md,
 * "Authentication".
 */
@Controller('auth')
export class AuthController {
  /**
   * @param sessions - Verifies the session cookie.
   * @param oauth - Signs a maintainer in through GitHub.
   */
  constructor(
    private readonly sessions: SessionService,
    private readonly oauth: OAuthService,
  ) {}

  /**
   * Starts the sign-in: sets the `state` cookie and redirects to the
   * authorization page of GitHub.
   *
   * @param response - The response, for the cookie and the redirect.
   */
  @Get('login')
  @Header('Cache-Control', 'no-store')
  login(@Res() response: RedirectResponse): void {
    const { state, authorizationUrl } = this.oauth.start();
    response.cookie(STATE_COOKIE_NAME, state, STATE_COOKIE_OPTIONS);
    response.redirect(authorizationUrl);
  }

  /**
   * Finishes the sign-in, when GitHub sends the browser back.
   *
   * @remarks
   * A maintainer gets the session cookie and goes to the maintainer page.
   * Everyone else, and every failure, gets no session and goes to the same page
   * with an error that does not tell the reason; the audit record holds it. The
   * `state` cookie is cleared in every case, so a `state` is used once.
   *
   * @param code - The query parameter `code`, unchecked.
   * @param state - The query parameter `state`, unchecked.
   * @param request - The request, for the `state` cookie.
   * @param response - The response, for the cookies and the redirect.
   */
  @Get('callback')
  @Header('Cache-Control', 'no-store')
  async callback(
    @Query('code') code: unknown,
    @Query('state') state: unknown,
    @Req() request: RequestWithCookies,
    @Res() response: RedirectResponse,
  ): Promise<void> {
    response.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);
    const session = await this.oauth.finish({
      code,
      state,
      expectedState: request.cookies[STATE_COOKIE_NAME],
    });
    if (session === null) {
      response.redirect(ACCESS_DENIED_PATH);
      return;
    }
    response.cookie(SESSION_COOKIE_NAME, session, SESSION_COOKIE_OPTIONS);
    response.redirect(SIGNED_IN_PATH);
  }

  /**
   * Tells the page whether a maintainer is signed in.
   *
   * @remarks
   * The endpoint is public: a request without a valid session gets `200` with
   * `authenticated: false`. The answer depends on the cookie, so no cache may
   * keep it.
   *
   * @param request - The request, for the session cookie.
   * @returns Whether there is a valid session, and its end. Never an identity
   * (FR-026).
   */
  @Get('session')
  @Header('Cache-Control', 'no-store')
  async session(@Req() request: RequestWithCookies): Promise<SessionResponse> {
    const session = await this.sessions.verify(
      request.cookies[SESSION_COOKIE_NAME],
    );
    return session === null
      ? { authenticated: false, expiresAt: null }
      : { authenticated: true, expiresAt: session.expiresAt.toISOString() };
  }
}
