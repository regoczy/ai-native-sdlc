import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import { aiReviewRoundsByChange, isReviewedChange } from '../derived-review';
import type { ChangeFact, Facts } from '../facts';
import {
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  type MetricWindow,
} from '../windows';

/**
 * The published definition of the review–fix rounds (FR-006, FR-010).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md, FR-010; data-model.md
 * "Derived values" and "Metric inputs"; research.md R18, whose limitation on
 * a change of the AI reviewer the definition states.
 */
export const reviewFixRoundsDefinition = {
  name: 'Review–fix rounds',
  calculation:
    'Mean number of AI review rounds per reviewed change merged in the window. A round is one commit of the change that the AI reviewer reviewed; a commit reviewed more than once is one round. The maximum number of rounds of a change in the window is shown next to the mean.',
  countedEvents:
    'Reviewed changes merged into the main branch in the window: changes on which the AI reviewer reviewed at least one commit. Changes opened by a bot are left out. A round counts whether or not its result block could be read.',
  attribution: {
    basis: 'merge_time',
    rule: 'Merge time of the change',
  },
  limitations: [
    'What the AI reviewer finds depends on its model, its effort, and its prompt. A change of these changes the number of rounds too, because every finding that is fixed adds a round. The version comparison separates the periods only if the workflow version changes; the model and the effort changed together with the version from v1 to v2 (ADR-0009). A reviewed change without a workflow version, such as a change of a person or one marked only by the ai-assisted label, is in no version; for such changes the merge date of ADR-0009 is the boundary.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'project_specific',
} as const satisfies MetricDefinition;

/**
 * The review–fix rounds as the dashboard response carries it: the metric and
 * the maximum (contracts/dashboard-api.md, `aiWorkflow.reviewFixRounds`).
 */
export type ReviewFixRoundsMetric = Metric & {
  /** The most rounds of a change in the sample, whatever the status; `null` when the sample is empty. */
  readonly max: number | null;
};

/**
 * The review–fix rounds in a window: the mean number of AI review rounds per
 * reviewed change, with its trend and the maximum (FR-010).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Derived values" and
 * "Metric inputs", research.md R18, and plan.md "Window attribution". The
 * sample is the reviewed changes merged in the window; bot changes are never
 * reviewed (FR-021). A change with incomplete AI review data stays in the
 * sample: its rounds are known even where a result block is not. The value
 * follows the status rule; `max` is given for every status with a non-empty
 * sample, like the context counts of the other AI workflow metrics.
 *
 * @param facts - The changes and their AI review rounds.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric with the maximum number of rounds.
 */
export function reviewFixRounds(
  facts: Pick<Facts, 'changes' | 'aiReviewRounds'>,
  window: MetricWindow,
): ReviewFixRoundsMetric {
  const roundsByChange = aiReviewRoundsByChange(facts.aiReviewRounds);
  const sample = facts.changes.filter(
    (change) =>
      isInWindow(window, change.mergedAt) &&
      isReviewedChange(change, roundsByChange),
  );
  const roundsOf = (change: ChangeFact) =>
    roundsByChange.get(change.prNumber)?.length ?? 0;

  const meanOf = (items: readonly ChangeFact[]) =>
    items.reduce((sum, change) => sum + roundsOf(change), 0) / items.length;
  return {
    ...headline(sample.length, () => meanOf(sample)),
    unit: 'per_change',
    sampleSize: sample.length,
    sampleOf: 'changes',
    attribution: reviewFixRoundsDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (change) => change.mergedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => meanOf(items)),
    ),
    max: sample.length === 0 ? null : Math.max(...sample.map(roundsOf)),
  };
}
