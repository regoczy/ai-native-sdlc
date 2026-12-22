/**
 * A fixture-backed `fetch` that stands in for the GitHub REST API in tests
 * (research.md R19).
 *
 * @remarks
 * It is injected into the GitHub client, so that no test uses the network. It
 * answers from fixtures, can answer with errors and rate limits, and records
 * every request.
 *
 * @packageDocumentation
 */

/** The installation token that the fixture `fetch` issues by default. */
export const FIXTURE_INSTALLATION_TOKEN =
  'ghs_fixtureInstallationToken0000000000';

/** The statuses of a redirect that `fetch` follows with the same method. */
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 307, 308]);

/** One answer of the fixture `fetch`. */
export type FixtureResponse =
  | {
      readonly status: number;
      /** A JSON value, or the bytes of a binary body such as a zip archive. */
      readonly body?: unknown;
      readonly headers?: Readonly<Record<string, string>>;
    }
  /** The request fails before a response, as `fetch` fails when the network is down. */
  | { readonly networkError: true };

/** A request as the fixture `fetch` received it. */
export interface FixtureRequest {
  readonly method: string;
  readonly url: URL;
  readonly headers: Headers;
  /** The parsed JSON body, if the request has one. */
  readonly body: unknown;
}

/**
 * How the fixture `fetch` answers one route.
 *
 * @remarks
 * A single response answers every request. A list answers the requests in
 * order and repeats its last entry once it is used up, so `[rateLimited(),
 * ok]` answers the first request with a rate limit and every later one with
 * `ok`. A function computes the answer from the request.
 */
export type FixtureHandler =
  | FixtureResponse
  | readonly FixtureResponse[]
  | ((request: FixtureRequest) => FixtureResponse);

/**
 * The routes of the fixture `fetch`.
 *
 * @remarks
 * A key is the method and the path of the API, for example
 * `GET /repos/owner/name/pulls`. The query string is not part of the key; a
 * handler function can read it from the request.
 */
export type FixtureRoutes = Readonly<Record<string, FixtureHandler>>;

/** The fixture `fetch` and the requests it has received. */
export interface FixtureFetch {
  /** The `fetch` function to inject into the GitHub client. */
  readonly fetch: typeof fetch;
  /** Every request received so far, in order. */
  readonly requests: readonly FixtureRequest[];
}

/** The response of a successful request with a JSON or binary body. */
export function ok(
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): FixtureResponse {
  return { status: 200, body, headers };
}

/**
 * A response that GitHub sends when the primary rate limit is used up.
 *
 * @param resetInSeconds - The seconds until the limit resets.
 */
export function rateLimited(resetInSeconds: number): FixtureResponse {
  const reset = Math.ceil(Date.now() / 1000) + resetInSeconds;
  return {
    status: 403,
    body: { message: 'API rate limit exceeded for installation.' },
    headers: {
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': '0',
      'x-ratelimit-reset': String(reset),
    },
  };
}

/**
 * A response that GitHub sends when a secondary rate limit is hit.
 *
 * @param retryAfterSeconds - The value of the `retry-after` header.
 */
export function secondaryRateLimited(
  retryAfterSeconds: number,
): FixtureResponse {
  return {
    status: 429,
    body: { message: 'You have exceeded a secondary rate limit.' },
    headers: { 'retry-after': String(retryAfterSeconds) },
  };
}

/** A response with an error status and a GitHub error message. */
export function errorResponse(
  status: number,
  message: string,
): FixtureResponse {
  return { status, body: { message } };
}

/**
 * A response that GitHub sends for a resource that moved, such as an issue
 * that was transferred to another repository.
 *
 * @remarks
 * The fixture `fetch` follows it, as `fetch` does, unless the request asks
 * for `redirect: 'manual'`.
 *
 * @param location - The URL of the resource in its new place.
 */
export function movedPermanently(location: string): FixtureResponse {
  return {
    status: 301,
    body: { message: 'Moved Permanently', url: location },
    headers: { location },
  };
}

/** A failure of the network: `fetch` rejects instead of answering. */
export function networkError(): FixtureResponse {
  return { networkError: true };
}

/**
 * A handler that serves a list in pages, as GitHub does with the `page`
 * query parameter and the `link` header.
 *
 * @param pages - The items of each page, in order.
 */
export function paginated(
  pages: readonly (readonly unknown[])[],
): (request: FixtureRequest) => FixtureResponse {
  return (request) => {
    const page = Number(request.url.searchParams.get('page') ?? '1');
    const items = pages[page - 1];
    if (!Number.isInteger(page) || items === undefined) {
      return ok([]);
    }
    if (page >= pages.length) {
      return ok(items);
    }
    const next = new URL(request.url);
    next.searchParams.set('page', String(page + 1));
    return ok(items, { link: `<${next.href}>; rel="next"` });
  };
}

/**
 * The route that issues installation tokens, with the default token.
 *
 * @param installationId - The ID of the installation.
 */
export function installationTokenRoute(installationId: number): FixtureRoutes {
  return {
    [`POST /app/installations/${installationId}/access_tokens`]: {
      status: 201,
      body: {
        token: FIXTURE_INSTALLATION_TOKEN,
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        permissions: {
          metadata: 'read',
          contents: 'read',
          pull_requests: 'read',
          issues: 'read',
          actions: 'read',
        },
        repository_selection: 'selected',
      },
    },
  };
}

/**
 * Creates a fixture `fetch` that answers from `routes`.
 *
 * @remarks
 * A request to a route that has no fixture gets a 404 response that names
 * the route, so a missing fixture fails the test with a clear message. The
 * 404 is not retried. A redirect is followed to the route that its
 * `location` names, as `fetch` follows it, unless the request asks for
 * `redirect: 'manual'`; both requests are recorded.
 *
 * @param routes - The answers by method and path.
 * @returns The `fetch` function and the list of the requests it receives.
 */
export function createFixtureFetch(routes: FixtureRoutes): FixtureFetch {
  const requests: FixtureRequest[] = [];
  const calls = new Map<string, number>();

  const fixtureFetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const text = await request.text();
    const received: FixtureRequest = {
      method: request.method,
      url,
      headers: request.headers,
      body: text === '' ? undefined : JSON.parse(text),
    };
    requests.push(received);

    const key = `${request.method} ${url.pathname}`;
    const handler = routes[key];
    if (handler === undefined) {
      return toResponse(errorResponse(404, `No fixture for ${key}`));
    }
    const count = calls.get(key) ?? 0;
    calls.set(key, count + 1);
    let response: FixtureResponse;
    if (typeof handler === 'function') {
      response = handler(received);
    } else if (isResponseList(handler)) {
      response = handler[Math.min(count, handler.length - 1)];
    } else {
      response = handler;
    }
    const location =
      'status' in response && REDIRECT_STATUSES.has(response.status)
        ? response.headers?.['location']
        : undefined;
    if (location !== undefined && request.redirect === 'follow') {
      return fixtureFetch(new URL(location, url), {
        method: request.method,
        headers: request.headers,
        body: text === '' ? undefined : text,
        signal: request.signal,
      });
    }
    const answer = toResponse(response);
    // A constructed response has no URL; one of `fetch` has, and the
    // pagination of `octokit` reads it.
    Object.defineProperty(answer, 'url', { value: url.href });
    return answer;
  };

  return { fetch: fixtureFetch as typeof fetch, requests };
}

function isResponseList(
  handler: FixtureResponse | readonly FixtureResponse[],
): handler is readonly FixtureResponse[] {
  return Array.isArray(handler);
}

function toResponse(response: FixtureResponse): Response {
  if ('networkError' in response) {
    // The error that `fetch` raises when the network fails.
    throw new TypeError('fetch failed');
  }
  const headers = new Headers(response.headers);
  if (response.body instanceof Uint8Array) {
    headers.set('content-type', 'application/zip');
    return new Response(response.body, { status: response.status, headers });
  }
  if (response.body === undefined) {
    return new Response(null, { status: response.status, headers });
  }
  headers.set('content-type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(response.body), {
    status: response.status,
    headers,
  });
}
