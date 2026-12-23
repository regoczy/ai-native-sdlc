import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import {
  aiReviewRoundsByChange,
  isEscapedFinding,
  isReviewedChange,
} from '../derived-review';
import type { ChangeFact, Facts } from '../facts';
import {
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  type MetricWindow,
} from '../windows';

/**
 * The published definition of the AI review escape rate (FR-006, FR-011).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md, FR-011 and the "Escaped
 * findings" assumption; data-model.md "Derived values" and "Metric inputs";
 * research.md R18, whose rule and limitations the definition states.
 */
export const aiReviewEscapeRateDefinition = {
  name: 'AI review escape rate',
  calculation:
    'Number of reviewed changes merged in the window with at least one escaped finding divided by the number of reviewed changes merged in the window. A human finding is an inline comment of a review with the state "changes requested" by a person who is an owner, a member, or a collaborator of the repository; such a review without inline comments is one finding. The review of any other account is not counted. A human finding is escaped if its review was submitted on a commit that the AI reviewer had already reviewed at that time: the first AI review of that commit decides, and a re-run on the same commit does not change it. A later AI review round on a newer commit does not change it either: the fix of an escaped finding creates a new commit and a new round, and the finding stays escaped. A human finding on a commit that the AI reviewer had not yet reviewed is not escaped, because the AI review had no chance to raise it. Only escaped findings count. The number of escaped findings is shown next to the rate.',
  countedEvents:
    'Reviewed changes merged into the main branch in the window: changes on which the AI reviewer reviewed at least one commit. Changes opened by a bot are left out. A round counts whether or not its result block could be read.',
  attribution: {
    basis: 'merge_time',
    rule: 'Merge time of the change',
  },
  limitations: [
    'A dismissed review no longer has the state "changes requested" and is not counted.',
    'Whether the review of a person counts is decided by the association with the repository that GitHub reports when the data is collected: the current association of the person, not the one at the time of the review. Every collection reads the horizon again, so the findings of a person who is no longer an owner, a member, or a collaborator are not counted from the next collection on, and the earlier reviews of a person who becomes one are counted from then on.',
    'A human review submitted on a commit before the AI review of that commit has arrived is not counted as escaped, even if the AI review then misses the same problem. The same holds for a review for which GitHub no longer reports a commit.',
    'What the AI reviewer finds depends on its model, its effort, and its prompt. A change of these changes what the escape rate measures. The version comparison separates the periods only if the workflow version changes; the model and the effort changed together with the version from v1 to v2 (ADR-0009). A reviewed change without a workflow version, such as a change of a person or one marked only by the ai-assisted label, is in no version; for such changes the merge date of ADR-0009 is the boundary.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'project_specific',
} as const satisfies MetricDefinition;

/**
 * The AI review escape rate as the dashboard response carries it: the metric
 * and the number of escaped findings (contracts/dashboard-api.md,
 * `aiWorkflow.aiReviewEscapeRate`).
 */
export type AiReviewEscapeRateMetric = Metric & {
  /** The number of escaped findings of the changes in the sample, whatever the status. */
  readonly findingCount: number;
};

/**
 * The AI review escape rate in a window: the share of reviewed changes with
 * at least one escaped finding, with its trend and the number of escaped
 * findings (FR-011).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Derived values" and
 * "Metric inputs", research.md R18, and plan.md "Window attribution". The
 * sample is the reviewed changes merged in the window; bot changes are never
 * reviewed (FR-021). A change with incomplete AI review data stays in the
 * sample: whether a finding is escaped depends on the time of the round, not
 * on its result block. The value is a ratio from 0 to 1 and follows the
 * status rule; `findingCount` is given for every status, 0 when the sample is
 * empty.
 *
 * @param facts - The changes, their AI review rounds, and their review findings.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric with the number of escaped findings.
 */
export function aiReviewEscapeRate(
  facts: Pick<Facts, 'changes' | 'aiReviewRounds' | 'reviewFindings'>,
  window: MetricWindow,
): AiReviewEscapeRateMetric {
  const roundsByChange = aiReviewRoundsByChange(facts.aiReviewRounds);
  const sample = facts.changes.filter(
    (change) =>
      isInWindow(window, change.mergedAt) &&
      isReviewedChange(change, roundsByChange),
  );
  const escapedByChange = new Map<number, number>();
  for (const finding of facts.reviewFindings) {
    if (isEscapedFinding(finding, roundsByChange)) {
      escapedByChange.set(
        finding.prNumber,
        (escapedByChange.get(finding.prNumber) ?? 0) + 1,
      );
    }
  }
  const escapedOf = (change: ChangeFact) =>
    escapedByChange.get(change.prNumber) ?? 0;

  const rateOf = (items: readonly ChangeFact[]) =>
    items.filter((change) => escapedOf(change) > 0).length / items.length;
  return {
    ...headline(sample.length, () => rateOf(sample)),
    unit: 'ratio',
    sampleSize: sample.length,
    sampleOf: 'changes',
    attribution: aiReviewEscapeRateDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (change) => change.mergedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => rateOf(items)),
    ),
    findingCount: sample.reduce((sum, change) => sum + escapedOf(change), 0),
  };
}
