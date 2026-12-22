import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  type NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import {
  type Session,
  SESSION_COOKIE_NAME,
  SessionService,
} from './session.service';

/**
 * The methods that change nothing, and so need no `Origin`.
 *
 * @remarks
 * Every other method needs one, so that a later endpoint is protected without
 * a change of this list.
 */
const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

/** The part of the request that the guard reads and extends. */
type GuardedRequest = {
  readonly method: string;
  readonly headers: { readonly origin?: string };
  /** Set by `cookie-parser`. */
  readonly cookies: Readonly<Record<string, unknown>>;
  maintainer?: Session;
};

/** The part of the response that the guard uses. */
type HeaderWriter = { setHeader(name: string, value: string): unknown };

/** A request that {@link MaintainerGuard} has let through. */
export interface MaintainerRequest {
  /**
   * The session of the maintainer, for the actor of the audit records.
   *
   * @remarks
   * Missing on a handler that the guard does not protect, so such a handler
   * fails instead of acting for nobody.
   */
  readonly maintainer: Session;
}

/**
 * Lets only a signed-in maintainer through (FR-024) and records every request
 * that it refuses (FR-025).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Maintainer
 * endpoints". The session is checked first, then the `Origin` header of a
 * request that can change something. Both checks come before the parameters are
 * validated. The allowlist is checked at the sign-in only
 * (docs/adr/0002-maintainer-authentication.md).
 *
 * The guard also sets `Cache-Control: no-store`, on the refused and on the
 * allowed requests, because the answer depends on the session.
 *
 * To use it in another module, import `AuthModule` there and read the
 * maintainer from the {@link MaintainerRequest}. There are two ways to apply it:
 *
 * - `@UseGuards(MaintainerGuard)` protects a handler or a controller. NestJS
 *   runs a guard only for a request that has a handler.
 * - As a middleware, it protects every request under a path, also one that no
 *   handler answers. `AdminModule` applies it so to `/api/admin`.
 */
@Injectable()
export class MaintainerGuard implements CanActivate, NestMiddleware {
  private readonly publicOrigin: string;

  /**
   * @param config - The configuration, for the public base URL.
   * @param sessions - Verifies the session cookie.
   * @param audit - Records the refused requests.
   */
  constructor(
    @Inject(APP_CONFIG) config: Pick<AppConfig, 'publicBaseUrl'>,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {
    // The base URL can end with a slash or have a path; an `Origin` has none.
    this.publicOrigin = new URL(config.publicBaseUrl).origin;
  }

  /**
   * Checks a request as a guard.
   *
   * @returns `true`. A refused request throws; see {@link check}.
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    await this.check(
      http.getRequest<GuardedRequest>(),
      http.getResponse<HeaderWriter>(),
    );
    return true;
  }

  /**
   * Checks a request as a middleware.
   *
   * @param next - Called only for a request that is let through. A refused
   * request throws; see {@link check}.
   */
  async use(
    request: GuardedRequest,
    response: HeaderWriter,
    next: () => void,
  ): Promise<void> {
    await this.check(request, response);
    next();
  }

  /**
   * Checks the session and the `Origin` of a request, and gives the request
   * the session of the maintainer.
   *
   * @throws UnauthorizedException (`401`) without a valid session.
   * @throws ForbiddenException (`403`) with a valid session, if the `Origin`
   * is missing or is not the public one.
   * @throws The error of the database (`500`) if the record of the refused
   * request cannot be stored.
   */
  private async check(
    request: GuardedRequest,
    response: HeaderWriter,
  ): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');

    const session = await this.sessions.verify(
      request.cookies[SESSION_COOKIE_NAME],
    );
    if (session === null) {
      await this.audit.record({
        action: 'admin.access',
        actor: 'anonymous',
        outcome: 'refused',
        detail: 'no_session',
      });
      throw new UnauthorizedException('A valid maintainer session is required');
    }
    // An exact comparison: a browser sends the scheme and the host in lower
    // case, and Node.js joins repeated headers with a comma.
    if (
      !SAFE_METHODS.has(request.method) &&
      request.headers.origin !== this.publicOrigin
    ) {
      await this.audit.record({
        action: 'admin.access',
        actor: `maintainer:${session.githubUserId}`,
        outcome: 'refused',
        detail: 'invalid_origin',
      });
      throw new ForbiddenException(
        'The Origin header must match the public base URL',
      );
    }
    request.maintainer = session;
  }
}
