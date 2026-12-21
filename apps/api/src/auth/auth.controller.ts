import type { SessionResponse } from '@ai-native-sdlc/contracts';
import { Controller, Get, Header, Req } from '@nestjs/common';
import { SESSION_COOKIE_NAME, SessionService } from './session.service';

/** The part of the request that the controller reads, set by `cookie-parser`. */
type RequestWithCookies = {
  readonly cookies: Readonly<Record<string, unknown>>;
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
  /** @param sessions - Verifies the session cookie. */
  constructor(private readonly sessions: SessionService) {}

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
