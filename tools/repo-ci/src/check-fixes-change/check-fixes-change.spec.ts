import { describe, expect, it } from 'vitest';
import {
  InvalidFixesChangeEnvironmentError,
  checkFixesChange,
  describeFixesChangeProblem,
} from './check-fixes-change';

/** The token of the tests; no message may contain it. */
const TOKEN = 'test-token-that-must-not-leak';

/** The environment of pull request 50 of the repository of the tests. */
const ENVIRONMENT: Readonly<Record<string, string>> = {
  PR_DESCRIPTION: '',
  PR_NUMBER: '50',
  MAIN_BRANCH: 'main',
  GITHUB_REPOSITORY: 'octo-org/octo-repo',
  GITHUB_API_URL: 'https://api.github.com',
  GITHUB_TOKEN: TOKEN,
};

/** The API URL of a pull request of the repository of the tests. */
function pullUrl(number: number): string {
  return `https://api.github.com/repos/octo-org/octo-repo/pulls/${number}`;
}

/** A pull request as GitHub returns it, with the fields the check reads. */
function pullRequest(
  number: number,
  mergedAt: string | null,
  baseRef: string,
): unknown {
  return {
    number,
    state: mergedAt === null ? 'open' : 'closed',
    merged_at: mergedAt,
    base: { ref: baseRef },
  };
}

/** A pull request merged into the main branch. */
const MERGED_INTO_MAIN = (number: number) =>
  pullRequest(number, '2026-12-20T10:00:00Z', 'main');

/** The answer of the fake `fetch` for one URL. */
interface FakeAnswer {
  status: number;
  body?: unknown;
}

/** A request that the fake `fetch` received. */
interface SentRequest {
  url: string;
  init: RequestInit | undefined;
}

/**
 * Builds a fake `fetch` that answers each URL with its own status and body,
 * and records the requests. A URL without an answer fails the test.
 */
function fakeFetch(answers: Readonly<Record<string, FakeAnswer>>): {
  fetch: typeof fetch;
  requests: SentRequest[];
} {
  const requests: SentRequest[] = [];
  const fake = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    const answer = answers[url];
    if (answer === undefined) {
      throw new Error(`Unexpected request to ${url}.`);
    }
    return new Response(
      typeof answer.body === 'string'
        ? answer.body
        : JSON.stringify(answer.body ?? { message: 'Not Found' }),
      {
        status: answer.status,
        headers: { 'content-type': 'application/json' },
      },
    );
  }) as typeof fetch;
  return { fetch: fake, requests };
}

/** A fake `fetch` that fails the test if the check sends a request. */
const NO_REQUEST = (async () => {
  throw new Error('The check must not send a request.');
}) as typeof fetch;

/** Runs the check with a description and the environment of the tests. */
function check(
  description: string,
  send: typeof fetch = NO_REQUEST,
  environment: Readonly<Record<string, string | undefined>> = ENVIRONMENT,
) {
  return checkFixesChange({
    environment: { ...environment, PR_DESCRIPTION: description },
    fetch: send,
  });
}

/** Runs the check and returns the error it throws. */
async function failure(
  description: string,
  send: typeof fetch = NO_REQUEST,
  environment: Readonly<Record<string, string | undefined>> = ENVIRONMENT,
): Promise<Error> {
  const error = await check(description, send, environment).then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof Error)) {
    throw new Error('Expected the check to fail.');
  }
  return error;
}

describe('checkFixesChange', () => {
  it('passes a description without a Fixes-change line and sends no request', async () => {
    await expect(check('Implements a change.')).resolves.toEqual({
      numbers: [],
      problems: [],
    });
  });

  it('passes the empty line of the pull request template and a missing description', async () => {
    await expect(check('## Follow-up fix\n\nFixes-change:\n')).resolves.toEqual(
      { numbers: [], problems: [] },
    );
    await expect(
      checkFixesChange({
        environment: { ...ENVIRONMENT, PR_DESCRIPTION: undefined },
        fetch: NO_REQUEST,
      }),
    ).resolves.toEqual({ numbers: [], problems: [] });
  });

  it('ignores the examples inside HTML comments, as the collector does', async () => {
    await expect(
      check('<!--\nFixes-change: #123\n-->\nFixes-change:'),
    ).resolves.toEqual({ numbers: [], problems: [] });
  });

  it('ignores lines that the collector does not read', async () => {
    await expect(
      check(
        [
          'Fixes-change: 12',
          'Fixes-change: #12 and #13',
          'See Fixes-change: #15',
          'Fixes-change: #0',
          'Fixes-change: #2147483648',
        ].join('\n'),
      ),
    ).resolves.toEqual({ numbers: [], problems: [] });
  });

  it('passes a line that names a pull request merged into the main branch', async () => {
    const { fetch, requests } = fakeFetch({
      [pullUrl(12)]: { status: 200, body: MERGED_INTO_MAIN(12) },
    });

    await expect(
      check('Summary\nfixes-change:#12  \r\n', fetch),
    ).resolves.toEqual({ numbers: [12], problems: [] });
    expect(requests).toHaveLength(1);
  });

  it('sends one request with the token, the API version, and no redirect for each number', async () => {
    const { fetch, requests } = fakeFetch({
      [pullUrl(12)]: { status: 200, body: MERGED_INTO_MAIN(12) },
      [pullUrl(7)]: { status: 200, body: MERGED_INTO_MAIN(7) },
    });

    await check(
      'Fixes-change: #12\nFixes-change: #7\nFixes-change: #12',
      fetch,
    );

    expect(requests.map((request) => request.url)).toEqual([
      pullUrl(12),
      pullUrl(7),
    ]);
    const headers = new Headers(requests[0].init?.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(headers.get('x-github-api-version')).toBe('2022-11-28');
    expect(headers.get('user-agent')).not.toBeNull();
    expect(requests[0].init?.redirect).toBe('manual');
  });

  it('fails a line that names the pull request itself, without a request', async () => {
    await expect(check('Fixes-change: #50')).resolves.toEqual({
      numbers: [50],
      problems: [{ number: 50, reason: 'self' }],
    });
  });

  it('fails a line that names an issue, or a number that is no pull request of the repository', async () => {
    const { fetch } = fakeFetch({
      [pullUrl(30)]: { status: 404 },
      [pullUrl(31)]: { status: 301 },
      [pullUrl(32)]: { status: 410 },
    });

    await expect(
      check('Fixes-change: #30\nFixes-change: #31\nFixes-change: #32', fetch),
    ).resolves.toEqual({
      numbers: [30, 31, 32],
      problems: [
        { number: 30, reason: 'not_a_pull_request' },
        { number: 31, reason: 'not_a_pull_request' },
        { number: 32, reason: 'not_a_pull_request' },
      ],
    });
  });

  it('fails a line that names a pull request that is not merged', async () => {
    const { fetch } = fakeFetch({
      [pullUrl(40)]: { status: 200, body: pullRequest(40, null, 'main') },
    });

    await expect(check('Fixes-change: #40', fetch)).resolves.toEqual({
      numbers: [40],
      problems: [{ number: 40, reason: 'not_merged' }],
    });
  });

  it('fails a line that names the pull request of a task merged into a batch branch', async () => {
    const { fetch } = fakeFetch({
      [pullUrl(41)]: {
        status: 200,
        body: pullRequest(41, '2026-12-20T10:00:00Z', 'batch/001-producers'),
      },
    });

    await expect(check('Fixes-change: #41', fetch)).resolves.toEqual({
      numbers: [41],
      problems: [{ number: 41, reason: 'merged_into_other_branch' }],
    });
  });

  it('compares the base branch with the main branch it is given', async () => {
    const { fetch } = fakeFetch({
      [pullUrl(12)]: {
        status: 200,
        body: pullRequest(12, '2026-12-20T10:00:00Z', 'trunk'),
      },
    });

    await expect(
      check('Fixes-change: #12', fetch, {
        ...ENVIRONMENT,
        MAIN_BRANCH: 'trunk',
      }),
    ).resolves.toEqual({ numbers: [12], problems: [] });
  });

  it('reports every refused line, not only the first', async () => {
    const { fetch } = fakeFetch({
      [pullUrl(12)]: { status: 200, body: MERGED_INTO_MAIN(12) },
      [pullUrl(30)]: { status: 404 },
    });

    const result = await check(
      'Fixes-change: #50\nFixes-change: #12\nFixes-change: #30',
      fetch,
    );

    expect(result.problems).toEqual([
      { number: 50, reason: 'self' },
      { number: 30, reason: 'not_a_pull_request' },
    ]);
  });

  it('fails without the token when GitHub answers with another status or body', async () => {
    const forbidden = await failure(
      'Fixes-change: #12',
      fakeFetch({ [pullUrl(12)]: { status: 403 } }).fetch,
    );
    expect(forbidden.message).toBe(
      'GitHub answered the request for pull request #12 with status 403.',
    );

    const notAPullRequest = await failure(
      'Fixes-change: #12',
      fakeFetch({ [pullUrl(12)]: { status: 200, body: { number: 12 } } }).fetch,
    );
    expect(notAPullRequest.message).toBe(
      'GitHub answered the request for pull request #12 with a body that is not a pull request.',
    );

    const notJson = await failure(
      'Fixes-change: #12',
      fakeFetch({ [pullUrl(12)]: { status: 200, body: 'not json' } }).fetch,
    );
    expect(notJson.message).toContain('a body that is not a pull request');

    for (const error of [forbidden, notAPullRequest, notJson]) {
      expect(error.message).not.toContain(TOKEN);
    }
  });

  it('fails when the request to GitHub fails', async () => {
    const send = (async () => {
      throw new Error('connection refused');
    }) as typeof fetch;

    const error = await failure('Fixes-change: #12', send);

    expect(error.message).toBe(
      'The request for pull request #12 to GitHub failed: connection refused.',
    );
  });

  it('fails when GitHub does not answer within the time limit', async () => {
    const hanging = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(init.signal?.reason),
        );
      })) as typeof fetch;

    const error = await checkFixesChange({
      environment: { ...ENVIRONMENT, PR_DESCRIPTION: 'Fixes-change: #12' },
      fetch: hanging,
      timeLimitMs: 10,
    }).then(
      () => undefined,
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(
      'The request for pull request #12 to GitHub failed',
    );
  });

  it('fails when the number of the pull request is not set or malformed', async () => {
    for (const value of [undefined, '', 'abc', '0', '-3', '1.5']) {
      const error = await failure('', NO_REQUEST, {
        ...ENVIRONMENT,
        PR_NUMBER: value,
      });
      expect(error).toBeInstanceOf(InvalidFixesChangeEnvironmentError);
      expect(error.message).toContain('PR_NUMBER');
    }
  });

  it('fails when a variable that the request needs is not set or malformed', async () => {
    const cases: [Record<string, string | undefined>, string][] = [
      [{ MAIN_BRANCH: undefined }, 'MAIN_BRANCH is not set.'],
      [{ GITHUB_TOKEN: '' }, 'GITHUB_TOKEN is not set.'],
      [{ GITHUB_REPOSITORY: undefined }, 'GITHUB_REPOSITORY is not set.'],
      [
        { GITHUB_REPOSITORY: 'octo-repo' },
        'GITHUB_REPOSITORY must be of the form <owner>/<name>.',
      ],
      // One `/` and no white space, but not a name that libs/contracts
      // allows.
      [
        { GITHUB_REPOSITORY: '../x' },
        'GITHUB_REPOSITORY must be of the form <owner>/<name>.',
      ],
      [
        { GITHUB_API_URL: 'http://api.github.com' },
        'GITHUB_API_URL must be an https URL.',
      ],
    ];
    for (const [change, message] of cases) {
      const error = await failure('Fixes-change: #12', NO_REQUEST, {
        ...ENVIRONMENT,
        ...change,
      });
      expect(error).toBeInstanceOf(InvalidFixesChangeEnvironmentError);
      expect(error.message).toBe(message);
    }
  });

  it('needs no token when no line names another pull request', async () => {
    await expect(
      check('Fixes-change: #50', NO_REQUEST, {
        ...ENVIRONMENT,
        GITHUB_TOKEN: undefined,
      }),
    ).resolves.toEqual({
      numbers: [50],
      problems: [{ number: 50, reason: 'self' }],
    });
  });
});

describe('describeFixesChangeProblem', () => {
  it('names the number and the rule of each refused line', () => {
    expect(
      describeFixesChangeProblem({ number: 50, reason: 'self' }, 'main'),
    ).toBe('Fixes-change: #50 names this pull request itself.');
    expect(
      describeFixesChangeProblem(
        { number: 30, reason: 'not_a_pull_request' },
        'main',
      ),
    ).toContain('Fixes-change: #30 names no pull request of the repository');
    expect(
      describeFixesChangeProblem({ number: 40, reason: 'not_merged' }, 'main'),
    ).toBe('Fixes-change: #40 names a pull request that is not merged.');
    expect(
      describeFixesChangeProblem(
        { number: 41, reason: 'merged_into_other_branch' },
        'main',
      ),
    ).toContain('merged into a branch other than main');
  });
});
