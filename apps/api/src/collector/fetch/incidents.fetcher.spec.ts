import { Octokit } from 'octokit';
import { describe, expect, it } from 'vitest';
import type { GitHubClient } from '../github/github.client';
import {
  createFixtureFetch,
  errorResponse,
  ok,
  paginated,
  type FixtureHandler,
} from '../testing/fixture-fetch';
import {
  incidentBodyFixture,
  incidentFixture,
  type IssueFixture,
} from '../testing/fixtures/issues';
import { fetchIncidents } from './incidents.fetcher';

const NOW = new Date('2026-12-18T12:00:00Z');

function run(handler: FixtureHandler) {
  const fixture = createFixtureFetch({
    'GET /repos/owner/name/issues': handler,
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
    result: fetchIncidents({ client, now: NOW }),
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

    expect(fetched).toEqual({ incidents: [], unlabelledIssueNumbers: [] });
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
});
