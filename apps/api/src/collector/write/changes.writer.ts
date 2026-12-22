import { type Insertable, sql, type Transaction } from 'kysely';
import type { ChangeFixLinkTable, Database } from '../../db/tables';
import { SafeMessageError } from '../../http/logger';
import type { FetchedChange } from '../fetch/changes.fetcher';
import type { FetchedIncidents } from '../fetch/incidents.fetcher';
import type {
  AiReviewRoundRow,
  FetchedReviews,
  ReviewFindingRow,
} from '../fetch/reviews.fetcher';
import { batches } from './batches';

/** A row of the table `change_fix_link`. */
type ChangeFixLinkRow = Insertable<ChangeFixLinkTable>;

/** What {@link writeChangesAndIncidents} writes, as the fetchers return it. */
export interface ChangesAndIncidents {
  /** The merged pull requests of the horizon. */
  readonly changes: readonly FetchedChange[];
  /** The reviews of exactly these pull requests. */
  readonly reviews: readonly FetchedReviews[];
  /** The issues of the horizon, and the stored incidents asked for by their number. */
  readonly incidents: FetchedIncidents;
}

/**
 * The fetched reviews do not fit the rules of data-model.md; the message names
 * only the number of the pull request.
 */
export class ReviewDataError extends SafeMessageError {
  override readonly name = 'ReviewDataError';
}

/**
 * Writes the changes and the incidents of a collection run: steps 1 and 2 of
 * data-model.md, "Write strategy of a collection run".
 *
 * @remarks
 * The child rows of each change are replaced and the other rows are upserted
 * by their natural key, so writing the same data again leaves the same rows
 * (FR-018). `change.first_deployment_run_number` is not touched: a later step
 * of the run sets it.
 *
 * @param trx - The open transaction of the run; the caller commits it or rolls
 * it back.
 * @param data - The fetched changes, reviews, and incidents.
 * @throws {@link ReviewDataError} if the reviews and the changes are not of the
 * same pull requests, if a round or a finding is of another pull request than
 * its entry, or if an AI finding has no round with a valid result, and the error
 * of the database if a statement fails.
 */
export async function writeChangesAndIncidents(
  trx: Transaction<Database>,
  { changes, reviews, incidents }: ChangesAndIncidents,
): Promise<void> {
  checkReviews(changes, reviews);
  await upsertChanges(trx, changes);
  await replaceReviews(trx, reviews);
  await replaceFixLinks(trx, changes);
  await upsertIncidents(trx, incidents);
}

/**
 * Checks the rules that the database does not enforce.
 *
 * @remarks
 * data-model.md `review_finding.commit_sha`: an AI finding needs a round of
 * the same change and commit with a valid result. Every round and finding must
 * name the pull request of its entry, so a match on the commit within the entry
 * is a match on the change too. The rounds of a change are replaced together
 * with its findings, so the fetched rounds are the stored ones. Reviews that are missing for a change would delete its stored rounds
 * without a trace, so that is an error too.
 */
function checkReviews(
  changes: readonly FetchedChange[],
  reviews: readonly FetchedReviews[],
): void {
  const changeNumbers = new Set(changes.map(({ row }) => row.pr_number));
  const reviewNumbers = new Set(reviews.map(({ prNumber }) => prNumber));
  for (const prNumber of changeNumbers) {
    if (!reviewNumbers.has(prNumber)) {
      throw new ReviewDataError(
        `The reviews of pull request ${prNumber} were not read`,
      );
    }
  }
  for (const { prNumber, rounds, findings } of reviews) {
    if (!changeNumbers.has(prNumber)) {
      throw new ReviewDataError(
        `Reviews were read for pull request ${prNumber}, which is not among the changes`,
      );
    }
    if ([...rounds, ...findings].some((row) => row.pr_number !== prNumber)) {
      throw new ReviewDataError(
        `The reviews of pull request ${prNumber} hold a round or a finding of another one`,
      );
    }
    const validCommits = new Set<string | null>(
      rounds
        .filter((round) => round.result_status === 'valid')
        .map((round) => round.commit_sha),
    );
    for (const { source, commit_sha } of findings) {
      if (source === 'ai' && !validCommits.has(commit_sha ?? null)) {
        throw new ReviewDataError(
          `An AI finding of pull request ${prNumber} has no round with a valid result`,
        );
      }
    }
  }
}

/** Inserts the changes, or updates the stored ones with the same number. */
async function upsertChanges(
  trx: Transaction<Database>,
  changes: readonly FetchedChange[],
): Promise<void> {
  for (const batch of batches(changes.map(({ row }) => row))) {
    await trx
      .insertInto('change')
      .values(batch)
      .onConflict((conflict) =>
        conflict.column('pr_number').doUpdateSet(({ ref }) => ({
          opened_at: ref('excluded.opened_at'),
          merged_at: ref('excluded.merged_at'),
          first_commit_authored_at: ref('excluded.first_commit_authored_at'),
          merge_commit_sha: ref('excluded.merge_commit_sha'),
          author_type: ref('excluded.author_type'),
          ai_assisted: ref('excluded.ai_assisted'),
          workflow_version: ref('excluded.workflow_version'),
          spec_refs: ref('excluded.spec_refs'),
          source_updated_at: ref('excluded.source_updated_at'),
        })),
      )
      .execute();
  }
}

/** Replaces the rounds and the findings of the pull requests. */
async function replaceReviews(
  trx: Transaction<Database>,
  reviews: readonly FetchedReviews[],
): Promise<void> {
  const prNumbers = reviews.map(({ prNumber }) => prNumber);
  await trx
    .deleteFrom('review_finding')
    .where('pr_number', '=', anyOf(prNumbers))
    .execute();
  await trx
    .deleteFrom('ai_review_round')
    .where('pr_number', '=', anyOf(prNumbers))
    .execute();

  const rounds: AiReviewRoundRow[] = reviews.flatMap((entry) => entry.rounds);
  for (const batch of batches(rounds)) {
    await trx.insertInto('ai_review_round').values(batch).execute();
  }
  const findings: ReviewFindingRow[] = reviews.flatMap(
    (entry) => entry.findings,
  );
  for (const batch of batches(findings)) {
    await trx.insertInto('review_finding').values(batch).execute();
  }
}

/**
 * Replaces the fix links of the changes.
 *
 * @remarks
 * Runs after all changes are stored, so that a revert finds its target also
 * when both are new.
 */
async function replaceFixLinks(
  trx: Transaction<Database>,
  changes: readonly FetchedChange[],
): Promise<void> {
  await trx
    .deleteFrom('change_fix_link')
    .where(
      'fixing_pr_number',
      '=',
      anyOf(changes.map(({ row }) => row.pr_number)),
    )
    .execute();

  const stored = await trx
    .selectFrom('change')
    .select(['pr_number', 'merge_commit_sha'])
    .execute();
  const mergeCommits = indexMergeCommits(stored);
  const links = changes.flatMap((change) => toFixLinks(change, mergeCommits));
  for (const batch of batches(links)) {
    await trx.insertInto('change_fix_link').values(batch).execute();
  }
}

/**
 * Length of the shortest SHA that a revert message can name
 * (contracts/repository-conventions.md, "Follow-up fix: reverts").
 */
const SHORTEST_REVERTED_SHA = 7;

/** The merge commits of the stored changes, indexed for the fix links. */
interface MergeCommitIndex {
  /** The numbers of all stored changes. */
  readonly prNumbers: ReadonlySet<number>;
  /**
   * The changes by the first {@link SHORTEST_REVERTED_SHA} characters of their
   * merge commit, each with its number and its merge commit.
   */
  readonly byPrefix: ReadonlyMap<
    string,
    readonly (readonly [number, string])[]
  >;
}

/**
 * Indexes the merge commits of the stored changes.
 *
 * @remarks
 * A reverted SHA is looked up by its first characters, so the time of a
 * lookup does not grow with the number of stored changes.
 *
 * @param stored - The number and the merge commit of every stored change.
 * @returns The index.
 */
function indexMergeCommits(
  stored: readonly { pr_number: number; merge_commit_sha: string }[],
): MergeCommitIndex {
  const byPrefix = new Map<string, (readonly [number, string])[]>();
  for (const { pr_number, merge_commit_sha } of stored) {
    const prefix = merge_commit_sha.slice(0, SHORTEST_REVERTED_SHA);
    const entries = byPrefix.get(prefix);
    if (entries) {
      entries.push([pr_number, merge_commit_sha]);
    } else {
      byPrefix.set(prefix, [[pr_number, merge_commit_sha]]);
    }
  }
  return {
    prNumbers: new Set(stored.map(({ pr_number }) => pr_number)),
    byPrefix,
  };
}

/**
 * Builds the fix links of one change (contracts/repository-conventions.md,
 * "Follow-up fix").
 *
 * @remarks
 * A revert needs a stored target; the target of a `Fixes-change` line may be
 * older than the stored changes. A link to the change itself is left out, and
 * a revert named both in the description and in a commit is one link.
 *
 * @param change - The fixing change.
 * @param mergeCommits - The merge commits of all stored changes.
 */
function toFixLinks(
  { row, fixLinks, revertedShas }: FetchedChange,
  mergeCommits: MergeCommitIndex,
): ChangeFixLinkRow[] {
  const fixed = new Set<number>();
  const reverted = new Set<number>();
  for (const { fixedPrNumber, kind } of fixLinks) {
    if (kind === 'fixes_change') {
      fixed.add(fixedPrNumber);
    } else if (mergeCommits.prNumbers.has(fixedPrNumber)) {
      reverted.add(fixedPrNumber);
    }
  }
  for (const revertedSha of revertedShas) {
    const candidates =
      mergeCommits.byPrefix.get(revertedSha.slice(0, SHORTEST_REVERTED_SHA)) ??
      [];
    const matches = candidates.filter(([, mergeCommit]) =>
      mergeCommit.startsWith(revertedSha),
    );
    // A shortened SHA that fits several changes does not say which one is meant.
    if (matches.length === 1) {
      reverted.add(matches[0][0]);
    }
  }

  const toRows = (
    targets: ReadonlySet<number>,
    kind: ChangeFixLinkRow['kind'],
  ): ChangeFixLinkRow[] =>
    [...targets]
      .filter((target) => target !== row.pr_number)
      .map((target) => ({
        fixing_pr_number: row.pr_number,
        fixed_pr_number: target,
        kind,
      }));
  return [...toRows(fixed, 'fixes_change'), ...toRows(reverted, 'revert')];
}

/**
 * Inserts or updates the incidents, and deletes the stored ones whose issue
 * does not carry the label any more or is gone.
 */
async function upsertIncidents(
  trx: Transaction<Database>,
  { incidents, unlabelledIssueNumbers, goneIssueNumbers }: FetchedIncidents,
): Promise<void> {
  for (const batch of batches(incidents)) {
    await trx
      .insertInto('incident')
      .values(batch)
      .onConflict((conflict) =>
        conflict.column('issue_number').doUpdateSet(({ ref }) => ({
          opened_at: ref('excluded.opened_at'),
          closed_at: ref('excluded.closed_at'),
          caused_by_run_number: ref('excluded.caused_by_run_number'),
        })),
      )
      .execute();
  }
  await trx
    .deleteFrom('incident')
    .where(
      'issue_number',
      '=',
      anyOf([...unlabelledIssueNumbers, ...goneIssueNumbers]),
    )
    .execute();
}

/** An `any(...)` over the numbers: one parameter, however many there are. */
function anyOf(numbers: readonly number[]) {
  return sql<number>`any(${[...numbers]}::integer[])`;
}
