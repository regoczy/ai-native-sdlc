import type { Insertable } from 'kysely';
import type { AiReviewRoundTable, ReviewFindingTable } from '../../db/tables';
import type { GitHubClient } from '../github/github.client';
import {
  classifyReviewer,
  type KnownAccounts,
} from '../parsers/account.classifier';
import { parseAiReviewResult } from '../parsers/ai-review-result.parser';

/** The state of a review that requests changes; a dismissed one has another state. */
const CHANGES_REQUESTED = 'CHANGES_REQUESTED';

/**
 * The associations with the repository whose "request changes" review holds
 * human findings (contracts/repository-conventions.md, "Accounts").
 */
const COUNTED_ASSOCIATIONS: ReadonlySet<string> = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);

/** The largest page GitHub returns. */
const PAGE_SIZE = 100;

/** A row of the table `ai_review_round` as it is read from GitHub. */
export type AiReviewRoundRow = Insertable<AiReviewRoundTable>;

/** A row of the table `review_finding` as it is read from GitHub. */
export type ReviewFindingRow = Insertable<ReviewFindingTable>;

/** The reviews of one pull request. */
export interface FetchedReviews {
  /** The number of the pull request. */
  readonly prNumber: number;
  /** The AI review rounds, one per reviewed commit, earliest first. */
  readonly rounds: readonly AiReviewRoundRow[];
  /** The AI findings of the valid rounds, then the human findings. */
  readonly findings: readonly ReviewFindingRow[];
}

/** The settings of {@link fetchReviews}. */
export interface FetchReviewsOptions {
  /** The client of the tracked repository. */
  readonly client: GitHubClient;
  /** The configured accounts, by numeric ID. */
  readonly accounts: KnownAccounts;
  /** The merged pull requests to read. */
  readonly prNumbers: readonly number[];
}

/** A review as GitHub returns it. */
type Review = Awaited<
  ReturnType<GitHubClient['octokit']['rest']['pulls']['listReviews']>
>['data'][number];

/** A review with the time of its submission. */
interface SubmittedReview {
  readonly review: Review;
  readonly submittedAt: Date;
}

/**
 * Reads the AI review rounds and the review findings of pull requests from
 * GitHub (research.md R18).
 *
 * @remarks
 * The review comments are read only for a pull request in which a person
 * requested changes: AI findings are counted from the result block alone
 * (contracts/ai-review-result.md). A "request changes" review of a person
 * holds human findings only if GitHub gives it the `author_association`
 * `OWNER`, `MEMBER`, or `COLLABORATOR`: the association of the person when the
 * review is read, not when it was submitted. The requests run one after another, as
 * GitHub asks of its clients, and any failed request fails the whole fetch, so
 * that a run never works with a part of the data (FR-020).
 *
 * Texts, paths, and accounts are not returned
 * (docs/adr/0005-author-type-only.md).
 *
 * @param options - The client, the accounts, and the pull requests.
 * @returns One entry per pull request, in the order of `prNumbers`.
 * @throws The `RequestError` of GitHub if a request fails.
 */
export async function fetchReviews(
  options: FetchReviewsOptions,
): Promise<FetchedReviews[]> {
  const fetched: FetchedReviews[] = [];
  for (const prNumber of options.prNumbers) {
    fetched.push(await fetchReviewsOf(options, prNumber));
  }
  return fetched;
}

/** Reads the rounds and the findings of one pull request. */
async function fetchReviewsOf(
  { client, accounts }: FetchReviewsOptions,
  prNumber: number,
): Promise<FetchedReviews> {
  const { octokit, repo } = client;
  const reviews = inOrderOfSubmission(
    await octokit.paginate(octokit.rest.pulls.listReviews, {
      ...repo,
      pull_number: prNumber,
      per_page: PAGE_SIZE,
    }),
  );
  const aiReviews: SubmittedReview[] = [];
  const humanReviews: SubmittedReview[] = [];
  for (const submitted of reviews) {
    const { user, state, author_association } = submitted.review;
    const role = classifyReviewer(
      // JSON holds the ID as a number; the types of octokit also allow bigint.
      user && { id: Number(user.id), type: user.type },
      accounts,
    );
    if (role === 'ai-reviewer') {
      aiReviews.push(submitted);
    } else if (
      role === 'person' &&
      state === CHANGES_REQUESTED &&
      COUNTED_ASSOCIATIONS.has(author_association)
    ) {
      humanReviews.push(submitted);
    }
  }

  const ai = readAiReviews(prNumber, aiReviews);
  const lineComments =
    humanReviews.length === 0
      ? new Map<number, number>()
      : await countLineComments(client, prNumber);
  return {
    prNumber,
    rounds: ai.rounds,
    findings: [
      ...ai.findings,
      ...humanReviews.flatMap((submitted) =>
        toHumanFindings(prNumber, submitted, lineComments),
      ),
    ],
  };
}

/**
 * Sorts the submitted reviews, earliest first.
 *
 * @remarks
 * A review without a submission time is a pending draft and is left out.
 * Reviews of the same second keep the order in which GitHub lists them.
 */
function inOrderOfSubmission(reviews: readonly Review[]): SubmittedReview[] {
  return reviews
    .flatMap((review) =>
      review.submitted_at
        ? [{ review, submittedAt: new Date(review.submitted_at) }]
        : [],
    )
    .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
}

/**
 * Builds one round per reviewed commit, and the findings of the valid rounds.
 *
 * @remarks
 * The result and the findings come from the latest review on the commit, the
 * time of the round from the first. A review without a commit is in no round.
 *
 * @param prNumber - The number of the pull request.
 * @param reviews - The reviews of the AI reviewer, earliest first.
 */
function readAiReviews(
  prNumber: number,
  reviews: readonly SubmittedReview[],
): { rounds: AiReviewRoundRow[]; findings: ReviewFindingRow[] } {
  const byCommit = new Map<
    string,
    { first: SubmittedReview; latest: SubmittedReview }
  >();
  for (const submitted of reviews) {
    const commitSha = submitted.review.commit_id;
    if (commitSha !== null) {
      const first = byCommit.get(commitSha)?.first ?? submitted;
      byCommit.set(commitSha, { first, latest: submitted });
    }
  }

  const rounds: AiReviewRoundRow[] = [];
  const findings: ReviewFindingRow[] = [];
  for (const [commitSha, { first, latest }] of byCommit) {
    const result = parseAiReviewResult(latest.review.body);
    rounds.push({
      pr_number: prNumber,
      commit_sha: commitSha,
      first_submitted_at: first.submittedAt,
      result_status: result.status,
    });
    if (result.status === 'valid') {
      for (const { severity, attachedToLine } of result.findings) {
        findings.push({
          pr_number: prNumber,
          source: 'ai',
          commit_sha: commitSha,
          severity,
          attached_to_line: attachedToLine,
          raised_at: latest.submittedAt,
        });
      }
    }
  }
  return { rounds, findings };
}

/** Counts the comments attached to a line, by the ID of their review. */
async function countLineComments(
  { octokit, repo }: GitHubClient,
  prNumber: number,
): Promise<Map<number, number>> {
  const comments = await octokit.paginate(
    octokit.rest.pulls.listReviewComments,
    { ...repo, pull_number: prNumber, per_page: PAGE_SIZE },
  );
  const counts = new Map<number, number>();
  for (const comment of comments) {
    // A comment on a whole file is not attached to a line.
    if (
      comment.pull_request_review_id !== null &&
      comment.subject_type !== 'file'
    ) {
      const reviewId = Number(comment.pull_request_review_id);
      counts.set(reviewId, (counts.get(reviewId) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Builds the findings of one review in which a person requested changes: one
 * per line comment, or a single one if the review has no line comment.
 */
function toHumanFindings(
  prNumber: number,
  { review, submittedAt }: SubmittedReview,
  lineComments: ReadonlyMap<number, number>,
): ReviewFindingRow[] {
  const count = lineComments.get(Number(review.id)) ?? 0;
  return Array.from({ length: Math.max(count, 1) }, () => ({
    pr_number: prNumber,
    source: 'human',
    commit_sha: review.commit_id,
    severity: null,
    attached_to_line: count > 0,
    raised_at: submittedAt,
  }));
}
