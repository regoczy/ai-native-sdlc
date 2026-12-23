import { Octokit } from 'octokit';
import { describe, expect, it } from 'vitest';
import type { GitHubClient } from '../github/github.client';
import {
  createFixtureFetch,
  errorResponse,
  ok,
  paginated,
  type FixtureRoutes,
} from '../testing/fixture-fetch';
import {
  FIXTURE_ACCOUNTS,
  FIXTURE_AGENT_ACCOUNT_ID,
  fixtureSha,
} from '../testing/fixtures/pull-requests';
import {
  aiReviewFixture,
  FIXTURE_AI_REVIEWER_ACCOUNT_ID,
  humanReviewFixture,
  resultBlockFixture,
  reviewCommentFixture,
  type ReviewCommentFixture,
  type ReviewFixture,
} from '../testing/fixtures/reviews';
import { fetchReviews } from './reviews.fetcher';

const PULLS = '/repos/owner/name/pulls';

async function run(routes: FixtureRoutes, prNumbers: readonly number[] = [7]) {
  const fixture = createFixtureFetch(routes);
  // The authentication of the client has its own tests (github.client.spec.ts).
  const client: GitHubClient = {
    octokit: new Octokit({
      request: { fetch: fixture.fetch },
      retry: { enabled: false },
    }),
    repo: { owner: 'owner', repo: 'name' },
  };
  const result = fetchReviews({
    client,
    accounts: {
      agentAccountId: FIXTURE_AGENT_ACCOUNT_ID,
      aiReviewerAccountId: FIXTURE_AI_REVIEWER_ACCOUNT_ID,
    },
    prNumbers,
  });
  return { result, requests: fixture.requests };
}

/** Fetches the reviews of pull request 7. */
async function fetchOne(
  reviews: readonly ReviewFixture[],
  comments: readonly ReviewCommentFixture[] = [],
) {
  const { result } = await run({
    [`GET ${PULLS}/7/reviews`]: ok(reviews),
    [`GET ${PULLS}/7/comments`]: ok(comments),
  });
  const fetched = await result;
  expect(fetched).toHaveLength(1);
  return fetched[0];
}

describe('fetchReviews', () => {
  it('returns a round and its findings for an AI review with a valid block', async () => {
    const fetched = await fetchOne([
      aiReviewFixture(1, {
        body: resultBlockFixture([
          { title: 'a', severity: 'high', path: 'a.ts', line: 3 },
          { title: 'b', severity: 'low', path: 'a.ts' },
          { title: 'c' },
        ]),
      }),
    ]);

    const common = {
      pr_number: 7,
      source: 'ai',
      commit_sha: fixtureSha(1),
      raised_at: new Date('2026-12-09T09:00:00Z'),
    };
    expect(fetched).toEqual({
      prNumber: 7,
      rounds: [
        {
          pr_number: 7,
          commit_sha: fixtureSha(1),
          first_submitted_at: new Date('2026-12-09T09:00:00Z'),
          result_status: 'valid',
        },
      ],
      findings: [
        { ...common, severity: 'high', attached_to_line: true },
        { ...common, severity: 'low', attached_to_line: false },
        { ...common, severity: null, attached_to_line: false },
      ],
    });
  });

  it('returns a round without findings for an empty list', async () => {
    const { rounds, findings } = await fetchOne([aiReviewFixture(1)]);

    expect(rounds).toMatchObject([{ result_status: 'valid' }]);
    expect(findings).toEqual([]);
  });

  it.each([
    ['missing', 'No block'],
    ['missing', resultBlockFixture([{ title: 'a' }]).repeat(2)],
    ['invalid', '<!-- ai-review-result: {"schemaVersion":1 -->'],
  ])(
    'counts a round with a %s block, without findings',
    async (status, body) => {
      const { rounds, findings } = await fetchOne([
        aiReviewFixture(1, { body }),
      ]);

      expect(rounds).toMatchObject([{ result_status: status }]);
      expect(findings).toEqual([]);
    },
  );

  it('counts one round per reviewed commit, earliest first', async () => {
    const { rounds } = await fetchOne([
      aiReviewFixture(2, {
        commit_id: fixtureSha(2),
        submitted_at: '2026-12-09T11:00:00Z',
      }),
      aiReviewFixture(1),
    ]);

    expect(rounds.map(({ commit_sha }) => commit_sha)).toEqual([
      fixtureSha(1),
      fixtureSha(2),
    ]);
  });

  it('uses the latest review of a commit, but the time of the first', async () => {
    // Listed latest first: the submission time decides, not the order.
    const { rounds, findings } = await fetchOne([
      aiReviewFixture(2, {
        body: resultBlockFixture([{ title: 'new', severity: 'medium' }]),
        submitted_at: '2026-12-09T12:00:00Z',
      }),
      aiReviewFixture(1, {
        body: resultBlockFixture([
          { title: 'old', severity: 'high' },
          { title: 'old', severity: 'high' },
        ]),
      }),
    ]);

    expect(rounds).toEqual([
      {
        pr_number: 7,
        commit_sha: fixtureSha(1),
        first_submitted_at: new Date('2026-12-09T09:00:00Z'),
        result_status: 'valid',
      },
    ]);
    expect(findings).toMatchObject([
      { severity: 'medium', raised_at: new Date('2026-12-09T12:00:00Z') },
    ]);
  });

  it('drops the findings of a valid review when a later one on the commit has no block', async () => {
    const { rounds, findings } = await fetchOne([
      aiReviewFixture(1, { body: resultBlockFixture([{ title: 'a' }]) }),
      aiReviewFixture(2, {
        body: 'No block',
        submitted_at: '2026-12-09T12:00:00Z',
      }),
    ]);

    expect(rounds).toMatchObject([{ result_status: 'missing' }]);
    expect(findings).toEqual([]);
  });

  it('counts no round for an AI review without a commit', async () => {
    const { rounds, findings } = await fetchOne([
      aiReviewFixture(1, {
        body: resultBlockFixture([{ title: 'a' }]),
        commit_id: null,
      }),
    ]);

    expect(rounds).toEqual([]);
    expect(findings).toEqual([]);
  });

  it('returns a human finding for each line comment of a review that requests changes', async () => {
    const { rounds, findings } = await fetchOne(
      [humanReviewFixture(1), humanReviewFixture(2, { state: 'COMMENTED' })],
      [
        reviewCommentFixture(1),
        reviewCommentFixture(1),
        reviewCommentFixture(2),
        reviewCommentFixture(null),
      ],
    );

    const finding = {
      pr_number: 7,
      source: 'human',
      commit_sha: fixtureSha(1),
      severity: null,
      attached_to_line: true,
      raised_at: new Date('2026-12-09T10:00:00Z'),
    };
    expect(rounds).toEqual([]);
    expect(findings).toEqual([finding, finding]);
  });

  it.each(['OWNER', 'MEMBER', 'COLLABORATOR'])(
    'returns the human findings of a review that requests changes by a person with the association %s',
    async (author_association) => {
      const { findings } = await fetchOne(
        [humanReviewFixture(1, { author_association })],
        [reviewCommentFixture(1), reviewCommentFixture(1)],
      );

      expect(findings).toMatchObject([
        { source: 'human' },
        { source: 'human' },
      ]);
    },
  );

  it('reads a review of the AI reviewer whatever its association', async () => {
    const { rounds } = await fetchOne([
      aiReviewFixture(1, { author_association: 'NONE' }),
    ]);

    expect(rounds).toMatchObject([{ result_status: 'valid' }]);
  });

  it.each([
    ['no comment', []],
    ['only comments on a file', ['file', 'file'] as const],
  ])(
    'returns one finding for a review that requests changes with %s',
    async (_name, subjects) => {
      const { findings } = await fetchOne(
        [humanReviewFixture(1)],
        subjects.map((subject_type) =>
          reviewCommentFixture(1, { subject_type }),
        ),
      );

      expect(findings).toMatchObject([
        { source: 'human', attached_to_line: false },
      ]);
    },
  );

  it('does not count a comment on a file next to a comment on a line', async () => {
    const { findings } = await fetchOne(
      [humanReviewFixture(1)],
      [
        reviewCommentFixture(1),
        reviewCommentFixture(1, { subject_type: 'file' }),
      ],
    );

    expect(findings).toMatchObject([{ attached_to_line: true }]);
  });

  it('keeps a human finding whose commit GitHub no longer reports', async () => {
    const { findings } = await fetchOne([
      humanReviewFixture(1, { commit_id: null }),
    ]);

    expect(findings).toMatchObject([{ source: 'human', commit_sha: null }]);
  });

  it('counts a review of a deleted account as a review of a person', async () => {
    const { findings } = await fetchOne([
      humanReviewFixture(1, { user: null }),
    ]);

    expect(findings).toHaveLength(1);
  });

  it.each<[string, Partial<ReviewFixture>]>([
    ['the agent account', { user: FIXTURE_ACCOUNTS.agent }],
    ['another bot', { user: FIXTURE_ACCOUNTS.bot }],
    ['a person who approves', { state: 'APPROVED' }],
    ['a person who comments', { state: 'COMMENTED' }],
    ['a person whose review was dismissed', { state: 'DISMISSED' }],
    ['a person who has not submitted it', { submitted_at: undefined }],
    ...[
      'CONTRIBUTOR',
      'FIRST_TIME_CONTRIBUTOR',
      'FIRST_TIMER',
      'MANNEQUIN',
      'NONE',
    ].map((author_association): [string, Partial<ReviewFixture>] => [
      `a person with the association ${author_association}`,
      { author_association },
    ]),
  ])(
    'ignores a review of %s, its block, and the comments',
    async (_name, overrides) => {
      const { result, requests } = await run({
        [`GET ${PULLS}/7/reviews`]: ok([
          humanReviewFixture(1, {
            body: resultBlockFixture([{ title: 'forged' }]),
            ...overrides,
          }),
        ]),
      });

      await expect(result).resolves.toEqual([
        { prNumber: 7, rounds: [], findings: [] },
      ]);
      expect(requests.map(({ url }) => url.pathname)).toEqual([
        `${PULLS}/7/reviews`,
      ]);
    },
  );

  it('returns no text, path, or account of a review', async () => {
    const fetched = await fetchOne(
      [
        aiReviewFixture(1, {
          body: resultBlockFixture([
            { title: 'Fixture title', path: 'fixture/path.ts', line: 1 },
          ]),
        }),
        humanReviewFixture(2),
      ],
      [reviewCommentFixture(2)],
    );

    expect(fetched.findings).toHaveLength(2);
    expect(JSON.stringify(fetched)).not.toMatch(/fixture|3001|4001/i);
  });

  it('reads every page of the reviews and of the comments', async () => {
    const { result } = await run({
      [`GET ${PULLS}/7/reviews`]: paginated([
        [aiReviewFixture(1)],
        [humanReviewFixture(2)],
      ]),
      [`GET ${PULLS}/7/comments`]: paginated([
        [reviewCommentFixture(2)],
        [reviewCommentFixture(2)],
      ]),
    });

    const [{ rounds, findings }] = await result;
    expect(rounds).toHaveLength(1);
    expect(findings).toHaveLength(2);
  });

  it('returns one entry per pull request, in the given order', async () => {
    const { result } = await run(
      {
        [`GET ${PULLS}/9/reviews`]: ok([]),
        [`GET ${PULLS}/8/reviews`]: ok([aiReviewFixture(1)]),
      },
      [9, 8],
    );

    await expect(result).resolves.toMatchObject([
      { prNumber: 9, rounds: [] },
      { prNumber: 8, rounds: [{ pr_number: 8 }] },
    ]);
  });

  it.each(['reviews', 'comments'])(
    'fails as a whole when the %s of one pull request cannot be read',
    async (failing) => {
      const { result } = await run(
        {
          [`GET ${PULLS}/9/reviews`]: ok([aiReviewFixture(1)]),
          [`GET ${PULLS}/8/reviews`]: ok([humanReviewFixture(2)]),
          [`GET ${PULLS}/8/comments`]: ok([]),
          [`GET ${PULLS}/8/${failing}`]: errorResponse(500, 'Server Error'),
        },
        [9, 8],
      );

      await expect(result).rejects.toMatchObject({ status: 500 });
    },
  );
});
