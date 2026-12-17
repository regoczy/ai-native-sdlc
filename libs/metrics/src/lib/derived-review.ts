import { isBotChange } from './derived-delivery';
import type {
  AiReviewRoundFact,
  ChangeFact,
  ChangeFixLinkFact,
  ReviewFindingFact,
} from './facts';

/** The length of the follow-up observation period of a change, in milliseconds. */
const OBSERVATION_PERIOD_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * The AI review rounds of each change, keyed by pull request number.
 *
 * @remarks
 * A change without a round has no entry. The order of the rounds is kept.
 *
 * @param rounds - All AI review rounds.
 * @returns The rounds of each change that has at least one.
 */
export function aiReviewRoundsByChange(
  rounds: readonly AiReviewRoundFact[],
): ReadonlyMap<number, readonly AiReviewRoundFact[]> {
  const byChange = new Map<number, AiReviewRoundFact[]>();
  for (const round of rounds) {
    const ofChange = byChange.get(round.prNumber);
    if (ofChange) {
      ofChange.push(round);
    } else {
      byChange.set(round.prNumber, [round]);
    }
  }
  return byChange;
}

/**
 * Whether a change is reviewed: the AI reviewer reviewed at least one of its
 * commits, and the change was not opened by a bot.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values". A bot
 * change is never reviewed, even with a round, because bot changes are left
 * out of every metric (FR-021).
 *
 * @param change - The change.
 * @param roundsByChange - The result of {@link aiReviewRoundsByChange} for all rounds.
 * @returns `true` if the change is not a bot change and has at least one AI review round.
 */
export function isReviewedChange(
  change: ChangeFact,
  roundsByChange: ReadonlyMap<number, readonly AiReviewRoundFact[]>,
): boolean {
  return (
    !isBotChange(change) &&
    (roundsByChange.get(change.prNumber)?.length ?? 0) > 0
  );
}

/**
 * Whether a change has incomplete AI review data: it is reviewed, and the
 * result block of at least one of its rounds was missing or unreadable.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values". Such a
 * change is left out of the AI review findings per change, because the
 * findings of the unreadable round are unknown, not zero
 * (contracts/ai-review-result.md). A change that is not reviewed (see
 * {@link isReviewedChange}) has no incomplete data: a change without a round,
 * and a bot change even with an unreadable round (FR-021).
 *
 * @param change - The change.
 * @param roundsByChange - The result of {@link aiReviewRoundsByChange} for all rounds.
 * @returns `true` if the change is reviewed and a round of it has a status other than `valid`.
 */
export function hasIncompleteAiReviewData(
  change: ChangeFact,
  roundsByChange: ReadonlyMap<number, readonly AiReviewRoundFact[]>,
): boolean {
  if (!isReviewedChange(change, roundsByChange)) {
    return false;
  }
  const rounds = roundsByChange.get(change.prNumber) ?? [];
  return rounds.some((round) => round.resultStatus !== 'valid');
}

/**
 * Whether a review finding is escaped: a human raised it on a revision that
 * the AI reviewer had already reviewed.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values", and
 * research.md R18. The time of the first AI review on the commit decides, so
 * a re-run on the same commit does not change the result. The status of the
 * round does not matter. An AI finding, and a human finding whose commit is
 * unknown, is never escaped. A human finding raised at the same time as the
 * first AI review is not escaped: the AI review must be earlier.
 *
 * @param finding - The review finding.
 * @param roundsByChange - The result of {@link aiReviewRoundsByChange} for all rounds.
 * @returns `true` if the finding is escaped.
 */
export function isEscapedFinding(
  finding: ReviewFindingFact,
  roundsByChange: ReadonlyMap<number, readonly AiReviewRoundFact[]>,
): boolean {
  if (finding.source !== 'human' || finding.commitSha === null) {
    return false;
  }
  const rounds = roundsByChange.get(finding.prNumber) ?? [];
  return rounds.some(
    (round) =>
      round.commitSha === finding.commitSha &&
      round.firstSubmittedAt.getTime() < finding.raisedAt.getTime(),
  );
}

/**
 * The end of the follow-up observation period of a change: its merge time
 * plus 14 days.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values", and
 * research.md R10. A fix merged up to this time counts, and the follow-up fix
 * rate counts the change in the window that contains this time.
 *
 * @param change - The change.
 * @returns The merge time plus 14 days, in UTC.
 */
export function observationEnd(change: ChangeFact): Date {
  return new Date(change.mergedAt.getTime() + OBSERVATION_PERIOD_MS);
}

/**
 * Whether a change is under observation: its 14-day observation period has
 * not ended at `asOf`.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values". A change
 * under observation is never part of the follow-up fix rate (research.md
 * R10). At `asOf` equal to the end of the period the period has ended.
 *
 * @param change - The change.
 * @param asOf - The end time of the collection run the facts come from.
 * @returns `true` if the end of the observation period is later than `asOf`.
 */
export function isUnderObservation(change: ChangeFact, asOf: Date): boolean {
  return observationEnd(change).getTime() > asOf.getTime();
}

/**
 * The pull request numbers of the changes that are followed by a fix.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values", and the
 * "Follow-up fix" definition of spec.md. A change is followed by a fix when
 * another change links to it with a `Fixes-change:` line or a revert, and was
 * merged within 14 days of its merge: not before its merge and not after the
 * end of its observation period ({@link observationEnd}). Both changes must be
 * among the given changes, because both merge times are needed. A link from a
 * change to itself is ignored.
 *
 * @param changes - All changes.
 * @param links - All fix and revert links between changes.
 * @returns The pull request numbers of the changes followed by a fix.
 */
export function fixedChangeNumbers(
  changes: readonly ChangeFact[],
  links: readonly ChangeFixLinkFact[],
): ReadonlySet<number> {
  const byNumber = new Map(changes.map((change) => [change.prNumber, change]));
  const fixed = new Set<number>();
  for (const link of links) {
    const fixing = byNumber.get(link.fixingPrNumber);
    const target = byNumber.get(link.fixedPrNumber);
    if (!fixing || !target || fixing.prNumber === target.prNumber) {
      continue;
    }
    const fixMergedAt = fixing.mergedAt.getTime();
    if (
      fixMergedAt >= target.mergedAt.getTime() &&
      fixMergedAt <= observationEnd(target).getTime()
    ) {
      fixed.add(target.prNumber);
    }
  }
  return fixed;
}

/**
 * Whether a change is followed by a fix within 14 days of its merge.
 *
 * @param change - The change.
 * @param fixedChanges - The result of {@link fixedChangeNumbers} for all changes and links.
 * @returns `true` if the change is followed by a fix.
 */
export function isFollowedByFix(
  change: ChangeFact,
  fixedChanges: ReadonlySet<number>,
): boolean {
  return fixedChanges.has(change.prNumber);
}
