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
 * The published definition of the AI-assisted share (FR-006, FR-008).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md, FR-007, FR-008 and the
 * "AI-assistance marker" assumption; data-model.md "Metric inputs"; plan.md
 * "Window attribution". The spec requires the definition to state that
 * contributors apply the marker.
 */
export const aiAssistedShareDefinition = {
  name: 'AI-assisted share',
  calculation:
    'Number of AI-assisted changes merged in the window divided by the number of changes merged in the window. A change is AI-assisted when its pull request carries the ai-assisted label or any of its commits has an Assisted-by: trailer. The number of AI-assisted changes is shown next to the share.',
  countedEvents:
    'Changes merged into the main branch in the window. Changes opened by a bot are left out and reported as one count.',
  attribution: {
    basis: 'merge_time',
    rule: 'Merge time of the change',
  },
  limitations: [
    'Contributors apply the AI-assistance marker themselves. A change made with AI assistance but without the marker counts as not AI-assisted, so the share can be too low.',
    'The marker is read again on every collection run, so the value of a past window changes when a marker is added or removed after the merge.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'project_specific',
} as const satisfies MetricDefinition;

/**
 * The AI-assisted share as the dashboard response carries it: the metric and
 * the number of AI-assisted changes (contracts/dashboard-api.md,
 * `aiWorkflow.aiAssistedShare`).
 */
export type AiAssistedShareMetric = Metric & {
  /** The number of AI-assisted non-bot changes merged in the window, whatever the status. */
  readonly count: number;
};

/**
 * The AI-assisted share in a window: AI-assisted changes as a share of all
 * changes, with its trend and the count of AI-assisted changes (FR-007,
 * FR-008).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Metric inputs" and plan.md
 * "Window attribution". The sample is the non-bot changes merged in the
 * window (FR-021). Whether a change is AI-assisted comes from the collector
 * (`aiAssisted`); the workflow version does not matter here. The value is a
 * ratio from 0 to 1 and follows the status rule; `count` is shown as context
 * and is given for every status, 0 when no change is in the window.
 *
 * @param facts - The changes.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric with the count of AI-assisted changes.
 */
export function aiAssistedShare(
  facts: Pick<Facts, 'changes'>,
  window: MetricWindow,
): AiAssistedShareMetric {
  const sample = withoutBotChanges(facts.changes).filter((change) =>
    isInWindow(window, change.mergedAt),
  );

  const countOf = (items: readonly ChangeFact[]) =>
    items.filter((change) => change.aiAssisted).length;
  const shareOf = (items: readonly ChangeFact[]) =>
    countOf(items) / items.length;
  return {
    ...headline(sample.length, () => shareOf(sample)),
    unit: 'ratio',
    sampleSize: sample.length,
    sampleOf: 'changes',
    attribution: aiAssistedShareDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (change) => change.mergedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => shareOf(items)),
    ),
    count: countOf(sample),
  };
}
