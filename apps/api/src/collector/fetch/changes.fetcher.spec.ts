import { Octokit } from 'octokit';
import { describe, expect, it } from 'vitest';
import type { GitHubClient } from '../github/github.client';
import {
  createFixtureFetch,
  errorResponse,
  ok,
  paginated,
  type FixtureHandler,
  type FixtureRoutes,
} from '../testing/fixture-fetch';
import {
  commitFixture,
  FIXTURE_ACCOUNTS,
  FIXTURE_AGENT_ACCOUNT_ID,
  fixtureSha,
  pullRequestFixture,
  type CommitFixture,
  type PullRequestFixture,
} from '../testing/fixtures/pull-requests';
import { ChangeDataError, fetchChanges } from './changes.fetcher';

const NOW = new Date('2026-12-18T12:00:00Z');
/** 120 days before {@link NOW}. */
const HORIZON_START = '2026-08-20T12:00:00Z';
const PULLS = '/repos/owner/name/pulls';

function commitsRoute(
  number: number,
  handler: FixtureHandler = ok([commitFixture()]),
): FixtureRoutes {
  return { [`GET ${PULLS}/${number}/commits`]: handler };
}

async function run(routes: FixtureRoutes) {
  const fixture = createFixtureFetch(routes);
  // The authentication of the client has its own tests (github.client.spec.ts).
  const client: GitHubClient = {
    octokit: new Octokit({
      request: { fetch: fixture.fetch },
      retry: { enabled: false },
    }),
    repo: { owner: 'owner', repo: 'name' },
  };
  const result = fetchChanges({
    client,
    accounts: { agentAccountId: FIXTURE_AGENT_ACCOUNT_ID },
    now: NOW,
  });
  return { result, requests: fixture.requests };
}

/** Fetches one merged pull request and returns its change. */
async function fetchOne(
  overrides: Partial<PullRequestFixture> = {},
  commits: readonly CommitFixture[] = [commitFixture()],
) {
  const { result } = await run({
    [`GET ${PULLS}`]: ok([pullRequestFixture(7, overrides)]),
    ...commitsRoute(7, ok(commits)),
  });
  const changes = await result;
  expect(changes).toHaveLength(1);
  return changes[0];
}

describe('fetchChanges', () => {
  it('returns the row, the fix links, and the reverted commits of a change', async () => {
    const change = await fetchOne(
      {
        user: FIXTURE_ACCOUNTS.agent,
        body: [
          'Implements 001/US3 and 001/FR-017.',
          '<!-- Example: 001/US1, Fixes-change: #1 -->',
          'Fixes-change: #5',
          'Reverts owner/name#4',
          'Reverts other/name#3',
        ].join('\n'),
      },
      [
        commitFixture(
          'feat: a\n\nAssisted-by: claude-code; workflow=v1',
          '2026-12-08T10:00:00Z',
        ),
        commitFixture(
          `Revert "b"\n\nThis reverts commit ${fixtureSha(0xabc)}.\n\nAssisted-by: claude-code; workflow=v2`,
          '2026-12-08T06:00:00+02:00',
        ),
      ],
    );

    expect(change).toEqual({
      row: {
        pr_number: 7,
        opened_at: new Date('2026-12-09T08:00:00Z'),
        merged_at: new Date('2026-12-10T09:00:00Z'),
        first_commit_authored_at: new Date('2026-12-08T04:00:00Z'),
        merge_commit_sha: fixtureSha(7),
        author_type: 'agent',
        ai_assisted: true,
        workflow_version: 'v2',
        spec_refs: ['001/US3', '001/FR-017'],
        source_updated_at: new Date('2026-12-10T09:30:00Z'),
      },
      fixLinks: [
        { fixedPrNumber: 5, kind: 'fixes_change' },
        { fixedPrNumber: 4, kind: 'revert' },
      ],
      revertedShas: [fixtureSha(0xabc)],
    });
  });

  it('returns a change without markers', async () => {
    const change = await fetchOne();

    expect(change.row).toMatchObject({
      ai_assisted: false,
      workflow_version: null,
      spec_refs: [],
    });
    expect(change.fixLinks).toEqual([]);
    expect(change.revertedShas).toEqual([]);
  });

  it.each([
    ['ai-assisted', true],
    ['AI-Assisted', false],
    ['ai-assisted-by', false],
  ])('reads the label %s as AI-assisted: %s', async (name, expected) => {
    const change = await fetchOne({ labels: [{ name: 'other' }, { name }] });

    expect(change.row.ai_assisted).toBe(expected);
    expect(change.row.workflow_version).toBeNull();
  });

  it.each([
    ['agent', FIXTURE_ACCOUNTS.agent],
    ['bot', FIXTURE_ACCOUNTS.bot],
    ['person', FIXTURE_ACCOUNTS.person],
    ['person', null],
  ])('gives the author type %s', async (expected, user) => {
    const change = await fetchOne({ user });

    expect(change.row.author_type).toBe(expected);
  });

  it('returns no title, account, or text of the pull request', async () => {
    const change = await fetchOne({ body: 'Free text' }, [
      commitFixture('Message text'),
    ]);

    expect(JSON.stringify(change)).not.toMatch(
      /fixture|3001|free text|message text/i,
    );
  });

  it('reads only pull requests into main, latest update first', async () => {
    const { result, requests } = await run({ [`GET ${PULLS}`]: ok([]) });

    await expect(result).resolves.toEqual([]);
    expect(requests).toHaveLength(1);
    expect(Object.fromEntries(requests[0].url.searchParams)).toMatchObject({
      base: 'main',
      state: 'closed',
      sort: 'updated',
      direction: 'desc',
    });
  });

  it('reads no commits of a pull request that was closed without a merge', async () => {
    const { result, requests } = await run({
      [`GET ${PULLS}`]: ok([
        pullRequestFixture(9, { merged_at: null }),
        pullRequestFixture(8),
      ]),
      ...commitsRoute(8),
    });

    expect((await result).map(({ row }) => row.pr_number)).toEqual([8]);
    expect(requests.map(({ url }) => url.pathname)).toEqual([
      PULLS,
      `${PULLS}/8/commits`,
    ]);
  });

  it('stops at the first pull request updated before the 120 days', async () => {
    const { result, requests } = await run({
      [`GET ${PULLS}`]: paginated([
        [pullRequestFixture(9)],
        [
          pullRequestFixture(8, { updated_at: HORIZON_START }),
          pullRequestFixture(7, { updated_at: '2026-08-20T11:59:59Z' }),
        ],
        [pullRequestFixture(6, { updated_at: '2026-08-01T00:00:00Z' })],
      ]),
      ...commitsRoute(9),
      ...commitsRoute(8),
    });

    expect((await result).map(({ row }) => row.pr_number)).toEqual([9, 8]);
    expect(requests.filter(({ url }) => url.pathname === PULLS)).toHaveLength(
      2,
    );
  });

  it('returns a pull request once when the list shifts between two pages', async () => {
    const { result } = await run({
      [`GET ${PULLS}`]: paginated([
        [pullRequestFixture(9), pullRequestFixture(8)],
        [pullRequestFixture(8), pullRequestFixture(7)],
      ]),
      ...commitsRoute(9),
      ...commitsRoute(8),
      ...commitsRoute(7),
    });

    expect((await result).map(({ row }) => row.pr_number)).toEqual([9, 8, 7]);
  });

  it('reads every page of the commits', async () => {
    const { result } = await run({
      [`GET ${PULLS}`]: ok([pullRequestFixture(7)]),
      ...commitsRoute(
        7,
        paginated([
          [commitFixture('a\n\nAssisted-by: x; workflow=v1')],
          [commitFixture('b\n\nAssisted-by: x; workflow=v2')],
        ]),
      ),
    });

    expect((await result)[0].row.workflow_version).toBe('v2');
  });

  it('fails as a whole when the commits of one change cannot be read', async () => {
    const { result } = await run({
      [`GET ${PULLS}`]: ok([pullRequestFixture(9), pullRequestFixture(8)]),
      ...commitsRoute(9),
      ...commitsRoute(8, errorResponse(500, 'Server Error')),
    });

    await expect(result).rejects.toMatchObject({ status: 500 });
  });

  it.each([
    ['merge commit', { merge_commit_sha: null }, [commitFixture()]],
    ['author date', {}, [commitFixture('a', null)]],
    ['commit', {}, []],
  ])(
    'fails with the number of a merged pull request that has no %s',
    async (_name, overrides, commits) => {
      const call = fetchOne(overrides, commits);

      await expect(call).rejects.toBeInstanceOf(ChangeDataError);
      await expect(call).rejects.toThrow('Pull request 7');
    },
  );
});
