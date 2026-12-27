import { describe, expect, it } from 'vitest';
import { checkHealth, formatWarning } from './check-health';

/** One answer of the fake server: a status, or the error of the request. */
type Answer = number | Error;

/**
 * Runs the check against a fake server and a fake clock.
 *
 * @remarks
 * The last answer repeats. Only the pauses let the clock move.
 */
async function check(answers: readonly Answer[], baseUrl?: string) {
  let time = 0;
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fake = (async (input: string | URL | Request, init?: RequestInit) => {
    const answer = answers[Math.min(requests.length, answers.length - 1)];
    requests.push({ url: String(input), init });
    if (answer instanceof Error) {
      throw answer;
    }
    return new Response(null, { status: answer });
  }) as typeof fetch;
  const result = await checkHealth({
    environment: { PUBLIC_BASE_URL: baseUrl ?? 'https://dashboard.example' },
    fetch: fake,
    pause: async (milliseconds) => {
      time += milliseconds;
    },
    now: () => time,
    pauseMs: 5_000,
    totalLimitMs: 20_000,
  });
  return { result, requests };
}

/** The error of `fetch` for a request that got no answer. */
function fetchError(code: string): Error {
  return new TypeError('fetch failed', {
    cause: Object.assign(new Error('low-level text'), { code }),
  });
}

describe('checkHealth', () => {
  it('ends with the first answer 200', async () => {
    const { result, requests } = await check([200]);
    expect(result).toEqual({
      healthy: true,
      message: 'https://dashboard.example/api/health answers with status 200.',
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.init?.redirect).toBe('manual');
  });

  it('waits for an application that is still starting', async () => {
    const { result, requests } = await check([
      fetchError('ECONNREFUSED'),
      404,
      502,
      200,
    ]);
    expect(result.healthy).toBe(true);
    expect(requests).toHaveLength(4);
  });

  it.each([204, 301, 404, 500, 503])(
    'reports the status %i when the time is up',
    async (status) => {
      const { result, requests } = await check([status]);
      expect(result.healthy).toBe(false);
      expect(result.message).toContain(`status ${status} and not with 200`);
      expect(requests).toHaveLength(4);
    },
  );

  it.each(['ENOTFOUND', 'ECONNREFUSED', 'CERT_HAS_EXPIRED'])(
    'reports the error %s of a request without an answer',
    async (code) => {
      const { result } = await check([fetchError(code)]);
      expect(result.healthy).toBe(false);
      expect(result.message).toContain(`gives no answer: ${code}.`);
    },
  );

  it('reports an answer that does not come in time', async () => {
    const { result } = await check([
      new DOMException('The operation timed out', 'TimeoutError'),
    ]);
    expect(result.healthy).toBe(false);
    expect(result.message).toContain('no answer within 10 seconds');
  });

  it.each(['', 'dashboard.example', 'http://dashboard.example'])(
    'sends no request to the address "%s"',
    async (baseUrl) => {
      const { result, requests } = await check([200], baseUrl);
      expect(result.healthy).toBe(false);
      expect(result.message).toContain('PUBLIC_BASE_URL is not an https URL');
      expect(requests).toHaveLength(0);
    },
  );
});

describe('formatWarning', () => {
  it('keeps a message on one line', () => {
    expect(formatWarning('100%\r\n::error::x')).toBe(
      '::warning title=Health check::100%25%0D%0A::error::x',
    );
  });
});
