import { Octokit } from 'octokit';
import { describe, expect, it } from 'vitest';
import type { GitHubClient } from '../github/github.client';
import {
  createFixtureFetch,
  errorResponse,
  type FixtureHandler,
  type FixtureRoutes,
  movedPermanently,
  networkError,
  ok,
  paginated,
} from '../testing/fixture-fetch';
import {
  incidentBodyFixture,
  incidentFixture,
  type IssueFixture,
  repositoryFixture,
} from '../testing/fixtures/issues';
import { fetchIncidents, type StoredIncident } from './incidents.fetcher';

const NOW = new Date('2026-12-18T12:00:00Z');
const API = 'https://api.github.com';
const REPO = '/repos/owner/name';

function run(
  handler: FixtureHandler,
  routes: FixtureRoutes = {},
  storedIncidents: readonly StoredIncident[] = [],
) {
  const fixture = createFixtureFetch({
    [`GET ${REPO}/issues`]: handler,
    ...routes,
  });
  // The authentication of the client has its own tests (github.client.spec.ts).
  const client: GitHubClient = {
    octokit: new Octokit({
      request: { fetch: fixture.fetch },
      retry: { enabled: false },
    }),
    repo: { owner: 'owner', repo: 'name' },
  };
  return {
    result: fetchIncidents({ client, now: NOW, storedIncidents }),
    requests: fixture.requests,
  };
}

/** Fetches the incidents of a list with one page. */
function fetchFrom(...issues: readonly IssueFixture[]) {
  return run(ok(issues)).result;
}

describe('fetchIncidents', () => {
  it('returns the rows of an open and a closed incident', async () => {
    const fetched = await fetchFrom(
      incidentFixture(7),
      incidentFixture(8, {
        body: incidentBodyFixture('deploy-58'),
        state: 'closed',
        closed_at: '2026-12-10T10:30:00Z',
      }),
    );

    expect(fetched).toEqual({
      incidents: [
        {
          issue_number: 7,
          opened_at: new Date('2026-12-10T08:00:00Z'),
          closed_at: null,
          caused_by_run_number: 57,
        },
        {
          issue_number: 8,
          opened_at: new Date('2026-12-10T08:00:00Z'),
          closed_at: new Date('2026-12-10T10:30:00Z'),
          caused_by_run_number: 58,
        },
      ],
      unlabelledIssueNumbers: [],
      goneIssueNumbers: [],
    });
  });

  it.each([
    ['an empty body', null],
    ['no heading', 'Broken by deploy-57'],
    ['no deployment ID', incidentBodyFixture('_No response_')],
  ])('returns an incident with %s without a deployment', async (_, body) => {
    const { incidents } = await fetchFrom(incidentFixture(7, { body }));

    expect(incidents).toMatchObject([
      { issue_number: 7, caused_by_run_number: null },
    ]);
  });

  it('returns only the number of an issue without the label', async () => {
    const fetched = await fetchFrom(
      incidentFixture(7, { labels: [] }),
      incidentFixture(8),
      incidentFixture(9, { labels: [{ name: 'bug' }] }),
    );

    expect(fetched.incidents.map((row) => row.issue_number)).toEqual([8]);
    expect(fetched.unlabelledIssueNumbers).toEqual([7, 9]);
  });

  it.each([
    ['incident', true],
    ['Incident', false],
    ['incident-review', false],
  ])('reads the label %s as an incident: %s', async (name, expected) => {
    const fetched = await fetchFrom(
      incidentFixture(7, { labels: [{ name: 'other' }, { name }] }),
      incidentFixture(8, { labels: ['other', name] }),
    );

    expect(fetched.incidents).toHaveLength(expected ? 2 : 0);
    expect(fetched.unlabelledIssueNumbers).toEqual(expected ? [] : [7, 8]);
  });

  it('leaves out pull requests, with and without the label', async () => {
    const pull_request = { url: 'https://api.github.com/fixture' };
    const fetched = await fetchFrom(
      incidentFixture(7, { pull_request }),
      incidentFixture(8, { pull_request, labels: [] }),
    );

    expect(fetched).toEqual({
      incidents: [],
      unlabelledIssueNumbers: [],
      goneIssueNumbers: [],
    });
  });

  it('returns no title, account, or text of the issue', async () => {
    const fetched = await fetchFrom(
      incidentFixture(7),
      incidentFixture(8, { labels: [] }),
    );

    expect(JSON.stringify(fetched)).not.toMatch(/fixture|3001/i);
  });

  it('asks for the issues of any state and label updated in the last 120 days', async () => {
    const { result, requests } = run(ok([]));

    await expect(result).resolves.toEqual({
      incidents: [],
      unlabelledIssueNumbers: [],
      goneIssueNumbers: [],
    });
    expect(requests).toHaveLength(1);
    const query = Object.fromEntries(requests[0].url.searchParams);
    expect(query).toMatchObject({
      state: 'all',
      since: '2026-08-20T12:00:00.000Z',
      sort: 'created',
      direction: 'asc',
    });
    expect(query).not.toHaveProperty('labels');
  });

  it('reads every page and returns an issue that is on two pages once, as read last', async () => {
    const { result } = run(
      paginated([
        [incidentFixture(7), incidentFixture(8)],
        [incidentFixture(8, { labels: [] }), incidentFixture(9)],
      ]),
    );

    const fetched = await result;
    expect(fetched.incidents.map((row) => row.issue_number)).toEqual([7, 9]);
    expect(fetched.unlabelledIssueNumbers).toEqual([8]);
  });

  it('fails as a whole when a later page cannot be read', async () => {
    const firstPage = paginated([[incidentFixture(7)], []]);
    const { result } = run((request) =>
      request.url.searchParams.get('page') === '2'
        ? errorResponse(500, 'Server Error')
        : firstPage(request),
    );

    await expect(result).rejects.toMatchObject({ status: 500 });
  });

  describe('a stored incident that the list does not hold', () => {
    /** Opened before the horizon, which starts at 2026-08-20T12:00:00Z. */
    const BEFORE_HORIZON = new Date('2026-08-01T08:00:00Z');
    const IN_HORIZON = new Date('2026-12-01T08:00:00Z');

    /** A stored incident; open unless it has a closing time. */
    function stored(
      issue_number: number,
      opened_at: Date,
      closed_at: Date | null = null,
    ): StoredIncident {
      return { issue_number, opened_at, closed_at };
    }

    /** The route of an issue asked for by its number. */
    function issueRoute(number: number, response: FixtureHandler) {
      return { [`GET ${REPO}/issues/${number}`]: response };
    }

    /** The route of the tracked repository, answered under its name now. */
    const repositoryRoute = {
      [`GET ${REPO}`]: ok(repositoryFixture()),
    };

    it('asks for an open one and for one opened in the horizon, and not for a closed one from before the horizon', async () => {
      const { result, requests } = run(
        ok([incidentFixture(7), incidentFixture(8, { labels: [] })]),
        {
          ...issueRoute(20, ok(incidentFixture(20))),
          ...issueRoute(
            21,
            ok(
              incidentFixture(21, {
                state: 'closed',
                closed_at: '2026-12-02T08:00:00Z',
              }),
            ),
          ),
          ...issueRoute(
            23,
            ok(
              incidentFixture(23, {
                state: 'closed',
                closed_at: '2026-08-21T08:00:00Z',
              }),
            ),
          ),
          ...repositoryRoute,
        },
        [
          // In the list, with and without the label: not asked for again.
          stored(7, BEFORE_HORIZON),
          stored(8, IN_HORIZON),
          stored(20, BEFORE_HORIZON),
          stored(21, IN_HORIZON, new Date('2026-12-02T08:00:00Z')),
          stored(22, BEFORE_HORIZON, new Date('2026-08-02T08:00:00Z')),
          // Opened at the start of the horizon, which belongs to it.
          stored(
            23,
            new Date('2026-08-20T12:00:00Z'),
            new Date('2026-08-21T08:00:00Z'),
          ),
        ],
      );

      const fetched = await result;
      expect(requests.map(({ url }) => url.pathname)).toEqual([
        `${REPO}/issues`,
        `${REPO}/issues/20`,
        `${REPO}`,
        `${REPO}/issues/21`,
        `${REPO}/issues/23`,
      ]);
      expect(fetched.incidents.map((row) => row.issue_number)).toEqual([
        7, 20, 21, 23,
      ]);
      expect(fetched.unlabelledIssueNumbers).toEqual([8]);
      expect(fetched.goneIssueNumbers).toEqual([]);
    });

    it('writes an issue that GitHub still returns like an issue of the list', async () => {
      const { result } = run(
        ok([]),
        {
          ...issueRoute(
            20,
            ok(
              incidentFixture(20, {
                body: incidentBodyFixture('deploy-58'),
                state: 'closed',
                closed_at: '2026-12-17T09:00:00Z',
              }),
            ),
          ),
          ...issueRoute(21, ok(incidentFixture(21, { labels: [] }))),
          ...repositoryRoute,
        },
        [stored(20, BEFORE_HORIZON), stored(21, IN_HORIZON)],
      );

      expect(await result).toEqual({
        incidents: [
          {
            issue_number: 20,
            opened_at: new Date('2026-12-10T08:00:00Z'),
            closed_at: new Date('2026-12-17T09:00:00Z'),
            caused_by_run_number: 58,
          },
        ],
        unlabelledIssueNumbers: [21],
        goneIssueNumbers: [],
      });
    });

    it.each<[string, FixtureRoutes]>([
      [
        'deleted (410)',
        issueRoute(20, errorResponse(410, 'This issue was deleted')),
      ],
      ['not found (404)', issueRoute(20, errorResponse(404, 'Not Found'))],
      [
        'transferred to a repository that the App cannot read (301, then 404)',
        {
          ...issueRoute(
            20,
            movedPermanently(`${API}/repositories/99/issues/3`),
          ),
          'GET /repositories/99/issues/3': errorResponse(404, 'Not Found'),
        },
      ],
      [
        'transferred to a repository that the App can read (301, then another repository)',
        {
          ...issueRoute(
            20,
            movedPermanently(`${API}/repositories/99/issues/3`),
          ),
          'GET /repositories/99/issues/3': ok(
            incidentFixture(3, {
              repository_url: `${API}/repos/owner/other`,
            }),
          ),
          ...repositoryRoute,
        },
      ],
    ])('returns the number of an issue that is %s', async (_, routes) => {
      const { result } = run(ok([]), routes, [stored(20, IN_HORIZON)]);

      expect(await result).toEqual({
        incidents: [],
        unlabelledIssueNumbers: [],
        goneIssueNumbers: [20],
      });
    });

    it.each([
      ['renamed', 'owner/new-name'],
      ['named in another case', 'Owner/Name'],
    ])(
      'does not take an issue of the tracked repository for a moved one when the repository is %s',
      async (_, name) => {
        const url = `${API}/repos/${name}`;
        // The old name redirects to the repository, as GitHub does after a rename.
        const { result } = run(
          ok([]),
          {
            ...issueRoute(
              20,
              movedPermanently(`${API}/repositories/1/issues/20`),
            ),
            'GET /repositories/1/issues/20': ok(
              incidentFixture(20, { repository_url: url }),
            ),
            [`GET ${REPO}`]: movedPermanently(`${API}/repositories/1`),
            'GET /repositories/1': ok(repositoryFixture(url)),
          },
          [stored(20, IN_HORIZON)],
        );

        const fetched = await result;
        expect(fetched.incidents.map((row) => row.issue_number)).toEqual([20]);
        expect(fetched.goneIssueNumbers).toEqual([]);
      },
    );

    it.each<[string, FixtureHandler]>([
      ['403', errorResponse(403, 'Resource not accessible by integration')],
      ['500', errorResponse(500, 'Server Error')],
      ['no response', networkError()],
    ])('fails as a whole when GitHub answers with %s', async (_, response) => {
      const { result } = run(ok([]), issueRoute(20, response), [
        stored(20, IN_HORIZON),
      ]);

      await expect(result).rejects.toThrow();
    });
  });
});
