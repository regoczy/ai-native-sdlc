import { FIXTURE_ACCOUNTS, fixtureSha } from './pull-requests';

/** The numeric ID of the AI reviewer account in the fixtures. */
export const FIXTURE_AI_REVIEWER_ACCOUNT_ID = 4001;

/** The AI reviewer account of the fixtures, as GitHub returns it. */
export const FIXTURE_AI_REVIEWER = {
  id: FIXTURE_AI_REVIEWER_ACCOUNT_ID,
  login: 'fixture-reviewer[bot]',
  type: 'Bot',
} as const;

/** The fields of a review of the GitHub REST API that the collector reads. */
export interface ReviewFixture {
  readonly id: number;
  readonly user: {
    readonly id: number;
    readonly login: string;
    readonly type: string;
  } | null;
  /** The association of the author with the repository, for example `OWNER` or `NONE`. */
  readonly author_association: string;
  readonly body: string;
  readonly state: string;
  /** Missing for a pending review. */
  readonly submitted_at?: string;
  readonly commit_id: string | null;
}

/** The fields of a review comment of the GitHub REST API that the collector reads. */
export interface ReviewCommentFixture {
  readonly pull_request_review_id: number | null;
  readonly path: string;
  readonly body: string;
  readonly subject_type: 'line' | 'file';
}

/** The body of an AI review with a result block that has the given findings. */
export function resultBlockFixture(findings: readonly object[] = []): string {
  const json = JSON.stringify({ schemaVersion: 1, findings });
  return `Fixture review text\n\n<!-- ai-review-result: ${json} -->`;
}

/**
 * A review of the AI reviewer on the commit `fixtureSha(1)`, with no findings.
 *
 * @param id - The ID of the review.
 * @param overrides - The fields that differ.
 */
export function aiReviewFixture(
  id: number,
  overrides: Partial<ReviewFixture> = {},
): ReviewFixture {
  return {
    id,
    user: FIXTURE_AI_REVIEWER,
    // A GitHub App is no owner, member, or collaborator of the repository.
    author_association: 'NONE',
    body: resultBlockFixture(),
    state: 'COMMENTED',
    submitted_at: '2026-12-09T09:00:00Z',
    commit_id: fixtureSha(1),
    ...overrides,
  };
}

/**
 * A review in which a person requests changes on the commit `fixtureSha(1)`.
 *
 * @remarks
 * The person is a collaborator of the repository, so the review holds human
 * findings (contracts/repository-conventions.md, "Accounts").
 *
 * @param id - The ID of the review.
 * @param overrides - The fields that differ.
 */
export function humanReviewFixture(
  id: number,
  overrides: Partial<ReviewFixture> = {},
): ReviewFixture {
  return {
    id,
    user: FIXTURE_ACCOUNTS.person,
    author_association: 'COLLABORATOR',
    body: 'Fixture review text',
    state: 'CHANGES_REQUESTED',
    submitted_at: '2026-12-09T10:00:00Z',
    commit_id: fixtureSha(1),
    ...overrides,
  };
}

/**
 * A review comment on a line.
 *
 * @param reviewId - The ID of the review it belongs to.
 * @param overrides - The fields that differ.
 */
export function reviewCommentFixture(
  reviewId: number | null,
  overrides: Partial<ReviewCommentFixture> = {},
): ReviewCommentFixture {
  return {
    pull_request_review_id: reviewId,
    path: 'fixture/path.ts',
    body: 'Fixture comment text',
    subject_type: 'line',
    ...overrides,
  };
}
