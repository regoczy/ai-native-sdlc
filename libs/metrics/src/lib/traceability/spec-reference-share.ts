import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import { withoutBotChanges } from '../derived-delivery';
import type { ChangeFact, Facts } from '../facts';
import {
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  type MetricWindow,
} from '../windows';

/**
 * The published definition of the spec reference share (FR-006, FR-013).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md, FR-013 and the "Spec
 * references" and "Window attribution" assumptions; data-model.md "Metric
 * inputs"; contracts/repository-conventions.md "Spec references"; plan.md
 * "Window attribution".
 */
export const specReferenceShareDefinition = {
  name: 'Spec reference share',
  calculation:
    'Number of changes merged in the window that reference at least one spec ID divided by the number of changes merged in the window. A change references a spec ID when its pull request description names one, for example 001/FR-003, 001/US2, or 001/US1-AS3.',
  countedEvents:
    'Changes merged into the main branch in the window. Changes opened by a bot are left out and reported as one count.',
  attribution: {
    basis: 'merge_time',
    rule: 'Merge time of the change',
  },
  limitations: [
    'Only the pull request description is read. A spec ID named only in a commit message, a comment, or an HTML comment of the description does not count.',
    'The collector does not check that a referenced ID exists in a spec, so a reference to an ID that no spec defines still counts.',
    'A reference shows that a change names a spec ID, not that the change implements it.',
    'The description is read again on every collection run, so the value of a past window changes when a description is edited after the merge.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'project_specific',
} as const satisfies MetricDefinition;

/**
 * The spec reference share in a window: changes that reference at least one
 * spec ID as a share of all changes, with its trend (FR-013).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Metric inputs" and plan.md
 * "Window attribution". The sample is the non-bot changes merged in the
 * window (FR-021). The spec IDs come from the collector (`specRefs`); a
 * change with any entry counts, whatever the number of entries. The value is
 * a ratio from 0 to 1 and follows the status rule.
 *
 * @param facts - The changes.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric.
 */
export function specReferenceShare(
  facts: Pick<Facts, 'changes'>,
  window: MetricWindow,
): Metric {
  const sample = withoutBotChanges(facts.changes).filter((change) =>
    isInWindow(window, change.mergedAt),
  );

  const shareOf = (items: readonly ChangeFact[]) =>
    items.filter((change) => change.specRefs.length > 0).length / items.length;
  return {
    ...headline(sample.length, () => shareOf(sample)),
    unit: 'ratio',
    sampleSize: sample.length,
    sampleOf: 'changes',
    attribution: specReferenceShareDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (change) => change.mergedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => shareOf(items)),
    ),
  };
}
