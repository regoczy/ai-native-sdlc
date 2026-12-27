/** Name of the environment variable with the public address of the dashboard. */
export const PUBLIC_BASE_URL_VARIABLE = 'PUBLIC_BASE_URL';

/** The time limit of one request in milliseconds. */
const DEFAULT_REQUEST_LIMIT_MS = 10_000;

/** The time between two requests in milliseconds. */
const DEFAULT_PAUSE_MS = 5_000;

/**
 * The time after which no further request is sent, in milliseconds.
 *
 * @remarks
 * The deploy command ends when the container runs. The application then still
 * migrates its database, and the proxy sends it requests only after its health
 * check has passed. At the first deployment the proxy also gets a certificate.
 */
const DEFAULT_TOTAL_LIMIT_MS = 120_000;

/** The outcome of the health check. */
export interface HealthResult {
  /** Whether the last answer had the status `200`. */
  readonly healthy: boolean;
  /** One sentence for the summary of the run and for the warning. */
  readonly message: string;
}

/**
 * Reads `GET /api/health` at the public address until the answer is `200` or
 * the time is up.
 *
 * @remarks
 * The function reports every outcome and throws for none: the server already
 * runs the new image, so the deployment has happened
 * (docs/adr/0012-deploy-path.md, "The deploy job connects to the server
 * itself"). A redirect is not followed, because it is not the answer `200`.
 *
 * @param options - `environment`: the environment variables, see
 *   {@link PUBLIC_BASE_URL_VARIABLE}; `fetch`, `pause`, and `now`: the
 *   request, the wait, and the clock, replaced in tests; `requestLimitMs`,
 *   `pauseMs`, and `totalLimitMs`: the times.
 * @returns The last outcome.
 */
export async function checkHealth(options: {
  environment: Readonly<Record<string, string | undefined>>;
  fetch?: typeof fetch;
  pause?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  requestLimitMs?: number;
  pauseMs?: number;
  totalLimitMs?: number;
}): Promise<HealthResult> {
  const baseUrl = options.environment[PUBLIC_BASE_URL_VARIABLE] ?? '';
  if (!URL.canParse(baseUrl) || new URL(baseUrl).protocol !== 'https:') {
    return {
      healthy: false,
      message: `The health check sent no request: ${PUBLIC_BASE_URL_VARIABLE} is not an https URL.`,
    };
  }
  const url = new URL('/api/health', baseUrl).href;
  const send = options.fetch ?? fetch;
  const pause = options.pause ?? wait;
  const now = options.now ?? Date.now;
  const pauseMs = options.pauseMs ?? DEFAULT_PAUSE_MS;
  const end = now() + (options.totalLimitMs ?? DEFAULT_TOTAL_LIMIT_MS);

  for (;;) {
    const outcome = await request(
      url,
      send,
      options.requestLimitMs ?? DEFAULT_REQUEST_LIMIT_MS,
    );
    if (outcome === 200) {
      return { healthy: true, message: `${url} answers with status 200.` };
    }
    if (now() + pauseMs >= end) {
      return {
        healthy: false,
        message:
          typeof outcome === 'number'
            ? `${url} answers with status ${outcome} and not with 200.`
            : `${url} gives no answer: ${outcome}.`,
      };
    }
    await pause(pauseMs);
  }
}

/**
 * Formats a warning for the log of GitHub Actions, which shows it on the page
 * of the run.
 *
 * @param message - The text of the warning.
 * @returns The workflow command, on one line.
 */
export function formatWarning(message: string): string {
  const escaped = message
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A');
  return `::warning title=Health check::${escaped}`;
}

/**
 * Sends one request.
 *
 * @returns The status of the answer, or the reason why there is none.
 */
async function request(
  url: string,
  send: typeof fetch,
  limitMs: number,
): Promise<number | string> {
  try {
    const response = await send(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(limitMs),
    });
    // Only the status counts; an unread body would keep the connection open.
    await response.body?.cancel().catch(() => undefined);
    return response.status;
  } catch (error) {
    return describeRequestError(error, limitMs);
  }
}

/**
 * Names the reason of a failed request.
 *
 * @remarks
 * `fetch` throws "fetch failed" for an error of the name, of the connection,
 * and of the certificate. Its cause has the code that tells them apart, such
 * as `ENOTFOUND`, `ECONNREFUSED`, or `CERT_HAS_EXPIRED`.
 */
function describeRequestError(error: unknown, limitMs: number): string {
  if (!(error instanceof Error)) {
    return 'the request failed';
  }
  if (error.name === 'TimeoutError') {
    return `no answer within ${limitMs / 1000} seconds`;
  }
  const { cause } = error;
  if (cause instanceof Error) {
    return 'code' in cause && typeof cause.code === 'string'
      ? cause.code
      : cause.message;
  }
  return error.message;
}

/** Waits for a number of milliseconds. */
function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
