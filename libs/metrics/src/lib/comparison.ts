import type { Comparison, Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import { followUpFixRate } from './ai-workflow/follow-up-fix-rate';
import { changeLeadTime } from './delivery/change-lead-time';
import type { ChangeFact, Facts } from './facts';
import type { MetricWindow } from './windows';

/**
 * The note shown with every comparison: it shows correlation, not cause
 * (FR-016).
 */
export const CORRELATION_NOTE =
  'This comparison shows correlation, not cause. AI-assisted and other changes can differ in size, kind, and author, so a difference between the groups does not show that AI assistance caused it.';

/**
 * The comparison of AI-assisted and other changes, as the dashboard response
 * carries it (contracts/dashboard-api.md, `comparison`).
 */
export interface AiAssistedComparison {
  /** Change lead time of the two groups. */
  readonly changeLeadTime: Comparison;
  /** Follow-up fix rate of the two groups. */
  readonly followUpFixRate: Comparison;
  /** The correlation note ({@link CORRELATION_NOTE}). */
  readonly note: string;
}

/** Whether a change is AI-assisted. */
const isAiAssisted = (change: ChangeFact): boolean => change.aiAssisted;

/** Whether a change is not AI-assisted. */
const isOther = (change: ChangeFact): boolean => !change.aiAssisted;

/**
 * The comparison of one metric between the two groups.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/contracts/dashboard-api.md, "Comparison".
 * The comparison is `available` only if both groups reach
 * {@link MIN_SAMPLE_SIZE}; then both metrics have the status `ok` and a value.
 *
 * @param metricName - The name of the metric in the reason, for example "change lead time".
 * @param aiAssisted - The metric over the AI-assisted changes.
 * @param other - The metric over the other changes.
 * @returns The comparison, or the reason why there is none, with both sample sizes.
 */
function compare(
  metricName: string,
  aiAssisted: Metric,
  other: Metric,
): Comparison {
  if (
    aiAssisted.sampleSize >= MIN_SAMPLE_SIZE &&
    other.sampleSize >= MIN_SAMPLE_SIZE &&
    aiAssisted.value !== null &&
    other.value !== null
  ) {
    return {
      status: 'available',
      aiAssisted: {
        value: aiAssisted.value,
        sampleSize: aiAssisted.sampleSize,
      },
      other: { value: other.value, sampleSize: other.sampleSize },
    };
  }
  const aiAssistedBelow = aiAssisted.sampleSize < MIN_SAMPLE_SIZE;
  const otherBelow = other.sampleSize < MIN_SAMPLE_SIZE;
  const groups =
    aiAssistedBelow && otherBelow
      ? 'both groups'
      : aiAssistedBelow
        ? 'the AI-assisted group'
        : 'the group of other changes';
  return {
    status: 'no_comparison_group',
    reason: `Fewer than ${MIN_SAMPLE_SIZE} changes in ${groups} count for ${metricName} in this period. A comparison needs at least ${MIN_SAMPLE_SIZE} changes in each group.`,
    sampleSizes: {
      aiAssisted: aiAssisted.sampleSize,
      other: other.sampleSize,
    },
  };
}

/**
 * The comparison of change lead time and follow-up fix rate between
 * AI-assisted and other changes in a window (FR-014, FR-016).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md FR-014 and FR-016,
 * contracts/dashboard-api.md "Comparison", and plan.md "Window attribution".
 * Each metric is calculated for each group under its own attribution rule and
 * keeps its own sample sizes, so one metric can be `available` while the
 * other is not. A change is AI-assisted by `ChangeFact.aiAssisted`; bot
 * changes are left out by both metrics (FR-021). For the follow-up fix rate,
 * a fix counts whichever group the fixing change belongs to.
 *
 * @param facts - The changes, the deployments, and the fix and revert links between changes.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns Both comparisons and the correlation note.
 */
export function aiAssistedComparison(
  facts: Pick<Facts, 'changes' | 'deployments' | 'changeFixLinks'>,
  window: MetricWindow,
): AiAssistedComparison {
  const leadTimeOf = (inGroup: (change: ChangeFact) => boolean) =>
    changeLeadTime(
      {
        changes: facts.changes.filter(inGroup),
        deployments: facts.deployments,
      },
      window,
    );
  return {
    changeLeadTime: compare(
      'change lead time',
      leadTimeOf(isAiAssisted),
      leadTimeOf(isOther),
    ),
    followUpFixRate: compare(
      'follow-up fix rate',
      followUpFixRate(facts, window, isAiAssisted),
      followUpFixRate(facts, window, isOther),
    ),
    note: CORRELATION_NOTE,
  };
}
