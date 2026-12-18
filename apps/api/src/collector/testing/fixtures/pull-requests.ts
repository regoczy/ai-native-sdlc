/** The numeric ID of the agent account in the fixtures. */
export const FIXTURE_AGENT_ACCOUNT_ID = 1001;

/** The accounts of the fixtures, as GitHub returns them. */
export const FIXTURE_ACCOUNTS = {
  agent: { id: FIXTURE_AGENT_ACCOUNT_ID, login: 'fixture-agent', type: 'User' },
  bot: { id: 2001, login: 'fixture-bot[bot]', type: 'Bot' },
  person: { id: 3001, login: 'fixture-person', type: 'User' },
} as const;

/** The fields of a pull request of the GitHub REST API that the collector reads. */
export interface PullRequestFixture {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly user: {
    readonly id: number;
    readonly login: string;
    readonly type: string;
  } | null;
  readonly labels: readonly { readonly name: string }[];
  readonly created_at: string;
  readonly updated_at: string;
  readonly merged_at: string | null;
  readonly merge_commit_sha: string | null;
}

/** The fields of a commit of the GitHub REST API that the collector reads. */
export interface CommitFixture {
  readonly sha: string;
  readonly commit: {
    readonly message: string;
    readonly author: { readonly name: string; readonly date?: string } | null;
  };
}

/** A 40-character SHA made from a number. */
export function fixtureSha(number: number): string {
  return number.toString(16).padStart(40, '0');
}

/**
 * A pull request of a person, merged on 2026-12-10, with no markers.
 *
 * @param number - The number; the merge commit is `fixtureSha(number)`.
 * @param overrides - The fields that differ.
 */
export function pullRequestFixture(
  number: number,
  overrides: Partial<PullRequestFixture> = {},
): PullRequestFixture {
  return {
    number,
    title: `Fixture title ${number}`,
    body: null,
    user: FIXTURE_ACCOUNTS.person,
    labels: [],
    created_at: '2026-12-09T08:00:00Z',
    updated_at: '2026-12-10T09:30:00Z',
    merged_at: '2026-12-10T09:00:00Z',
    merge_commit_sha: fixtureSha(number),
    ...overrides,
  };
}

/**
 * A commit of a pull request.
 *
 * @param message - The commit message.
 * @param authoredAt - The author date, or `null` for a commit without an author.
 */
export function commitFixture(
  message = 'feat: change something',
  authoredAt: string | null = '2026-12-09T07:00:00Z',
): CommitFixture {
  return {
    sha: fixtureSha(0xc0),
    commit: {
      message,
      author:
        authoredAt === null
          ? null
          : { name: 'Fixture Author', date: authoredAt },
    },
  };
}
