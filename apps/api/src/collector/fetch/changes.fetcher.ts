import type { Insertable } from 'kysely';
import { horizonStart } from '../../dashboard/facts.repository';
import type { ChangeTable } from '../../db/tables';
import { SafeMessageError } from '../../http/logger';
import type { GitHubClient } from '../github/github.client';
import {
  classifyAuthor,
  type KnownAccounts,
} from '../parsers/account.classifier';
import { parseCommits } from '../parsers/commit.parser';
import {
  parseDescription,
  type ParsedFixLink,
} from '../parsers/description.parser';

/** The branch whose merged pull requests are changes (data-model.md `change`). */
const MAIN_BRANCH = 'main';

/** The label that marks a change as AI-assisted; exact and case-sensitive. */
const AI_ASSISTED_LABEL = 'ai-assisted';

/** The largest page GitHub returns. */
const PAGE_SIZE = 100;

/**
 * A row of the table `change` as it is read from GitHub.
 *
 * @remarks
 * `first_deployment_run_number` is not part of it: the write step sets it from
 * the stored deployments.
 */
export type ChangeRow = Omit<
  Insertable<ChangeTable>,
  'first_deployment_run_number'
>;

/** One merged pull request, with what it says about the changes it fixes. */
export interface FetchedChange {
  /** The row of the table `change`. */
  readonly row: ChangeRow;
  /**
   * The changes that the description fixes or reverts.
   *
   * @remarks
   * A link that names the change itself is included; the write step leaves it
   * out.
   */
  readonly fixLinks: readonly ParsedFixLink[];
  /**
   * The commits that the commit messages revert, as full or shortened SHAs.
   *
   * @remarks
   * The write step resolves them to the merge commits of stored changes.
   */
  readonly revertedShas: readonly string[];
}

/** The settings of {@link fetchChanges}. */
export interface FetchChangesOptions {
  /** The client of the tracked repository. */
  readonly client: GitHubClient;
  /** The configured agent account, by numeric ID. */
  readonly accounts: Pick<KnownAccounts, 'agentAccountId'>;
  /** The time the horizon is counted back from. */
  readonly now: Date;
}

/** A pull request could not be read as a change; the message names only its number. */
export class ChangeDataError extends SafeMessageError {
  override readonly name = 'ChangeDataError';
}

/** A pull request as the list of GitHub returns it. */
type PullRequest = Awaited<
  ReturnType<GitHubClient['octokit']['rest']['pulls']['list']>
>['data'][number];

/**
 * Reads the changes of the collection horizon from GitHub (research.md R13).
 *
 * @remarks
 * The pull requests into main are listed by update time, latest first, and the
 * list is read only as far as the start of the horizon. The commits are read
 * only for merged pull requests. The requests run one after another, as GitHub
 * asks of its clients, and any failed request fails the whole fetch, so that a
 * run never works with a part of the data (FR-020).
 *
 * GitHub lists at most 250 commits of a pull request; the commits beyond that
 * are not read (contracts/repository-conventions.md, "General rules").
 *
 * Titles, texts, and accounts are not returned: the result holds only the
 * extracted values and the type of the author (docs/adr/0005-author-type-only.md).
 *
 * @param options - The client, the agent account, and the current time.
 * @returns The merged pull requests of the horizon, latest update first.
 * @throws {@link ChangeDataError} if GitHub reports no merge commit or no
 * usable author date for a merged pull request, and the `RequestError` of
 * GitHub if a request fails.
 */
export async function fetchChanges(
  options: FetchChangesOptions,
): Promise<FetchedChange[]> {
  const pullRequests = await listUpdatedSince(
    options.client,
    horizonStart(options.now),
  );
  const changes: FetchedChange[] = [];
  for (const pullRequest of pullRequests) {
    if (pullRequest.merged_at !== null) {
      changes.push(
        await fetchChange(options, pullRequest, pullRequest.merged_at),
      );
    }
  }
  return changes;
}

/** Lists the closed pull requests into main that were updated at or after `since`. */
async function listUpdatedSince(
  { octokit, repo }: GitHubClient,
  since: Date,
): Promise<PullRequest[]> {
  // By number: a pull request that is updated while the list is read moves the
  // others to a later page, where the last one of a page appears again.
  const found = new Map<number, PullRequest>();
  const pages = octokit.paginate.iterator(octokit.rest.pulls.list, {
    ...repo,
    state: 'closed',
    base: MAIN_BRANCH,
    sort: 'updated',
    direction: 'desc',
    per_page: PAGE_SIZE,
  });
  for await (const { data } of pages) {
    for (const pullRequest of data) {
      if (new Date(pullRequest.updated_at) < since) {
        return [...found.values()];
      }
      found.set(pullRequest.number, pullRequest);
    }
  }
  return [...found.values()];
}

/** Reads the commits of one merged pull request and builds its change. */
async function fetchChange(
  { client, accounts }: FetchChangesOptions,
  pullRequest: PullRequest,
  mergedAt: string,
): Promise<FetchedChange> {
  const { octokit, repo } = client;
  const { user } = pullRequest;
  const commits = parseCommits(
    await octokit.paginate(
      octokit.rest.pulls.listCommits,
      { ...repo, pull_number: pullRequest.number, per_page: PAGE_SIZE },
      ({ data }) =>
        data.map(({ commit }) => ({
          message: commit.message,
          authoredAt: commit.author?.date ?? null,
        })),
    ),
  );
  const description = parseDescription(
    pullRequest.body,
    `${repo.owner}/${repo.repo}`,
  );
  if (pullRequest.merge_commit_sha === null) {
    throw new ChangeDataError(
      `Pull request ${pullRequest.number} is merged but has no merge commit`,
    );
  }
  if (commits.firstCommitAuthoredAt === null) {
    throw new ChangeDataError(
      `Pull request ${pullRequest.number} has no commit with an author date`,
    );
  }
  return {
    row: {
      pr_number: pullRequest.number,
      opened_at: new Date(pullRequest.created_at),
      merged_at: new Date(mergedAt),
      first_commit_authored_at: commits.firstCommitAuthoredAt,
      merge_commit_sha: pullRequest.merge_commit_sha,
      author_type: classifyAuthor(
        // JSON holds the ID as a number; the types of octokit also allow bigint.
        user && { id: Number(user.id), type: user.type },
        accounts,
      ),
      ai_assisted:
        commits.assisted ||
        pullRequest.labels.some(({ name }) => name === AI_ASSISTED_LABEL),
      workflow_version: commits.workflowVersion,
      spec_refs: [...description.specRefs],
      source_updated_at: new Date(pullRequest.updated_at),
    },
    fixLinks: description.fixLinks,
    revertedShas: commits.revertedShas,
  };
}
