import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { type AuditEntry, AuditService } from '../audit/audit.service';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { SafeMessageError, toLoggableError } from '../http/logger';
import { SessionService } from './session.service';

const AUTHORIZATION_URL = 'https://github.com/login/oauth/authorize';
const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const USER_URL = 'https://api.github.com/user';

/** The path of the endpoint to which GitHub sends the browser back. */
const CALLBACK_PATH = '/api/auth/callback';

/** The length of a `state` value before its encoding: 256 random bits. */
const STATE_BYTES = 32;

/** The time limit of the requests to GitHub of one sign-in, in milliseconds. */
const TIME_LIMIT_MS = 10 * 1000;

/**
 * The name of the cookie that holds the `state` of a sign-in in progress.
 *
 * @remarks
 * The prefix `__Host-` keeps another host from setting the cookie, and with it
 * a `state` that it knows.
 */
export const STATE_COOKIE_NAME = '__Host-oauth-state';

/**
 * The attributes of the `state` cookie (research.md R1), as Express takes
 * them.
 *
 * @remarks
 * `maxAge` is in milliseconds: 10 minutes. `SameSite` is `lax` and not
 * `strict`, because the callback is a navigation that comes from GitHub, and
 * with `strict` the browser would not send the cookie.
 */
export const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: 10 * 60 * 1000,
} as const;

/** The part of GitHub's answer to the code exchange that is read. */
const accessTokenSchema = z.object({ access_token: z.string().min(1) });

/** The part of GitHub's answer to `GET /user` that is read. */
const userSchema = z.object({ id: z.int().positive() });

/** Injection token of the {@link OAuthOptions}. */
export const OAUTH_OPTIONS = Symbol('OAUTH_OPTIONS');

/** Settings of {@link OAuthService} that only tests change. */
export interface OAuthOptions {
  /** The `fetch` function of the requests to GitHub; the global one by default. */
  readonly fetch?: typeof fetch;
  /** The time limit of the requests in milliseconds; 10 seconds by default. */
  readonly timeLimitMs?: number;
}

/** A request to GitHub failed; the message holds no value of the answer. */
export class OAuthRequestError extends SafeMessageError {
  override readonly name = 'OAuthRequestError';
}

/** The start of a sign-in. */
export interface SignInStart {
  /** The value of the `state` cookie. */
  readonly state: string;
  /** The page of GitHub to which the browser is sent. */
  readonly authorizationUrl: string;
}

/**
 * The values of a request to the callback.
 *
 * @remarks
 * They come from the client and are not always strings: a value can be
 * missing, a repeated query parameter is a list, and `cookie-parser` turns a
 * cookie that starts with `j:` into an object.
 */
export interface SignInCallback {
  readonly code: unknown;
  readonly state: unknown;
  /** The value of the `state` cookie. */
  readonly expectedState: unknown;
}

/** Why a sign-in failed before the user was known: the detail of its record. */
type IdentificationFailure =
  | 'invalid_state'
  | 'missing_code'
  | 'code_exchange_failed'
  | 'user_request_failed';

/** Who signs in, or why that is not known. */
type Identification =
  | { readonly githubUserId: number }
  | { readonly failure: IdentificationFailure };

/**
 * The sign-in of the maintainer through the GitHub OAuth App (FR-024).
 *
 * @remarks
 * Design: research.md R1 and docs/adr/0002-maintainer-authentication.md. The
 * code, the client secret, and the access token of GitHub are in no log, error,
 * audit record, or response (FR-023).
 */
@Injectable()
export class OAuthService {
  private readonly logger = new Logger(OAuthService.name);
  private readonly callbackUrl: string;

  /**
   * @param config - The configuration, for the OAuth App, the allowlist, and
   * the public base URL.
   * @param sessions - Creates the session of a maintainer.
   * @param audit - Records every sign-in.
   * @param options - The settings that tests change.
   */
  constructor(
    @Inject(APP_CONFIG)
    private readonly config: Pick<AppConfig, 'publicBaseUrl' | 'signIn'>,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    @Inject(OAUTH_OPTIONS) private readonly options: OAuthOptions,
  ) {
    // Only the origin of the base URL: the API is at `/api` of the origin,
    // also when the base URL ends with a slash or has a path.
    this.callbackUrl = new URL(config.publicBaseUrl).origin + CALLBACK_PATH;
  }

  /**
   * Starts a sign-in.
   *
   * @returns A new random `state` and the authorization page of GitHub. The
   * URL asks for no scope.
   */
  start(): SignInStart {
    const state = randomBytes(STATE_BYTES).toString('base64url');
    const url = new URL(AUTHORIZATION_URL);
    url.searchParams.set('client_id', this.config.signIn.githubOauthClientId);
    url.searchParams.set('redirect_uri', this.callbackUrl);
    url.searchParams.set('state', state);
    return { state, authorizationUrl: url.href };
  }

  /**
   * Finishes a sign-in and records its outcome (FR-025).
   *
   * @remarks
   * Never rejects: whatever fails, nobody is signed in. The audit record is
   * stored before the token is returned, so there is no session without a
   * record (contracts/dashboard-api.md, "Audit records that cannot be
   * stored").
   *
   * @param callback - The values of the request.
   * @returns The value of the session cookie, or `null` if the sign-in is
   * refused.
   */
  async finish(callback: SignInCallback): Promise<string | null> {
    try {
      const identification = await this.identify(callback);
      if ('failure' in identification) {
        await this.record({
          actor: 'anonymous',
          outcome: 'refused',
          detail: identification.failure,
        });
        return null;
      }
      const { githubUserId } = identification;
      if (!this.config.signIn.maintainerGithubUserIds.includes(githubUserId)) {
        await this.record({
          actor: `github:${githubUserId}`,
          outcome: 'refused',
          detail: 'not_on_allowlist',
        });
        return null;
      }
      const token = await this.sessions.create(githubUserId);
      await this.record({
        actor: `maintainer:${githubUserId}`,
        outcome: 'allowed',
      });
      return token;
    } catch (error) {
      // The redirect does not show the error, and the record is missing.
      this.logError(
        'A sign-in could not be completed or recorded and is refused',
        error,
      );
      return null;
    }
  }

  /** Stores the audit record of a sign-in. */
  private record(entry: Omit<AuditEntry, 'action'>): Promise<void> {
    return this.audit.record({ action: 'auth.login', ...entry });
  }

  /** Checks the callback and asks GitHub who the user is. */
  private async identify({
    code,
    state,
    expectedState,
  }: SignInCallback): Promise<Identification> {
    if (!isSameState(state, expectedState)) {
      return { failure: 'invalid_state' };
    }
    // GitHub sends no code when the user cancels.
    if (typeof code !== 'string' || code === '') {
      return { failure: 'missing_code' };
    }
    let failure: IdentificationFailure = 'code_exchange_failed';
    try {
      const signal = AbortSignal.timeout(
        this.options.timeLimitMs ?? TIME_LIMIT_MS,
      );
      const accessToken = await this.exchangeCode(code, signal);
      failure = 'user_request_failed';
      // The token is used once and kept nowhere.
      return { githubUserId: await this.readUserId(accessToken, signal) };
    } catch (error) {
      this.logError(`A sign-in failed (${failure})`, error);
      return { failure };
    }
  }

  /** Exchanges the code of the callback for an access token. */
  private async exchangeCode(
    code: string,
    signal: AbortSignal,
  ): Promise<string> {
    const answer = await this.request(
      ACCESS_TOKEN_URL,
      {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          client_id: this.config.signIn.githubOauthClientId,
          client_secret: this.config.signIn.githubOauthClientSecret,
          code,
          redirect_uri: this.callbackUrl,
        }),
        signal,
      },
      accessTokenSchema,
    );
    return answer.access_token;
  }

  /** Reads the numeric ID of the user to whom the access token belongs. */
  private async readUserId(
    accessToken: string,
    signal: AbortSignal,
  ): Promise<number> {
    const user = await this.request(
      USER_URL,
      {
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${accessToken}`,
          // GitHub refuses a request without a user agent.
          'user-agent': 'ai-native-sdlc-dashboard',
          'x-github-api-version': '2022-11-28',
        },
        signal,
      },
      userSchema,
    );
    return user.id;
  }

  /**
   * Sends a request to GitHub and validates its answer.
   *
   * @remarks
   * GitHub answers a refused code with status 200 and an error in the body, so
   * the schema decides whether the request succeeded.
   */
  private async request<T>(
    url: string,
    init: RequestInit,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const send = this.options.fetch ?? fetch;
    // A redirect would send the credential of the request to another URL.
    const response = await send(url, { ...init, redirect: 'error' });
    if (!response.ok) {
      throw new OAuthRequestError(
        `GitHub answered with status ${response.status}`,
      );
    }
    const answer = schema.safeParse(await response.json());
    if (!answer.success) {
      throw new OAuthRequestError('GitHub answered without the expected value');
    }
    return answer.data;
  }

  /** Logs an error without a message that the API did not write (FR-023). */
  private logError(what: string, error: unknown): void {
    const { summary, stack } = toLoggableError(error);
    this.logger.error(`${what}: ${summary}`, stack);
  }
}

/**
 * Compares the `state` of the callback with the one of the cookie, in a time
 * that does not depend on where they differ.
 */
function isSameState(state: unknown, expectedState: unknown): boolean {
  if (
    typeof state !== 'string' ||
    typeof expectedState !== 'string' ||
    expectedState === ''
  ) {
    return false;
  }
  const actual = Buffer.from(state);
  const expected = Buffer.from(expectedState);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
