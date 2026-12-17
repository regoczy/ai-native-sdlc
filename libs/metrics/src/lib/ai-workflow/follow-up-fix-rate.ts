import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import { withoutBotChanges } from '../derived-delivery';
import {
  fixedChangeNumbers,
  isFollowedByFix,
  isUnderObservation,
  observationEnd,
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
 * The published definition of the follow-up fix rate (FR-006, FR-012).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md, FR-012 and the "Follow-up fix"
 * and "Follow-up fix rate observation" assumptions; data-model.md "Derived
 * values" and "Metric inputs"; research.md R10, which requires the definition
 * to state the 14-day lag; contracts/repository-conventions.md for the
 * `Fixes-change:` line and the revert text.
 */
export const followUpFixRateDefinition = {
  name: 'Follow-up fix rate',
  calculation:
    'Number of changes followed by a fix divided by the number of changes whose observation period ended in the window. The observation period of a change is the 14 days after its merge. A change is followed by a fix if, within these 14 days, another change is merged that names it in a "Fixes-change: #<number>" line of its description or reverts it. A revert is recognized from the text "Reverts <owner>/<repo>#<number>" of GitHub\'s revert pull request, or from a "This reverts commit <sha>" commit message. Changes whose observation period has not ended are never part of the rate: they are shown next to it as the number of changes under observation, together with how many of them already have a fix.',
  countedEvents:
    'Changes merged into the main branch whose 14-day observation period ended in the window. Changes opened by a bot are left out. A fix counts whoever opened the fixing change.',
  attribution: {
    basis: 'observation_end',
    rule: 'End of the observation period: merge time of the change plus 14 days',
  },
  limitations: [
    'The metric lags the others by 14 days: a change is counted only when its 14-day observation period has ended, so a 30-day window covers changes merged between 44 and 14 days before the end of the window.',
    'Contributors write the "Fixes-change:" line themselves. A fix without the line, and a revert without the revert text, is not counted, so the rate can be too low.',
    'A fix merged more than 14 days after the change it fixes is not counted.',
    'The descriptions are read again on every collection run, so the value of a past window changes when a "Fixes-change:" line is added or removed after the merge.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'project_specific',
} as const satisfies MetricDefinition;

/**
 * The follow-up fix rate as the dashboard response carries it: the metric and
 * the changes under observation (contracts/dashboard-api.md,
 * `aiWorkflow.followUpFixRate`).
 */
export type FollowUpFixRateMetric = Metric & {
  /** The non-bot changes whose observation period has not ended at `asOf`. */
  readonly underObservation: {
    /** The number of changes under observation. */
    readonly count: number;
    /** How many of the changes under observation already have a fix. */
    readonly alreadyFixed: number;
  };
};

/**
 * The follow-up fix rate in a window: the share of changes followed by a fix
 * among the changes whose observation period ended in the window, with its
 * trend and the changes still under observation (FR-012).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Derived values" and
 * "Metric inputs", research.md R10, and plan.md "Window attribution". The
 * sample is the non-bot changes (FR-021) whose observation end lies in the
 * window; the window ends at `asOf`, so their period has ended. Each change is
 * put into the trend bucket of its observation end. A fix counts whoever
 * opened the fixing change. Only changes merged at or before `asOf` are read,
 * as fixed and as fixing changes. The changes under observation are those
 * whose period has not ended at `asOf`; they do not depend on the length of
 * the window. The value is a ratio from 0 to 1 and follows the status rule;
 * `underObservation` is given for every status.
 *
 * `inGroup` restricts the counted changes, and the changes under
 * observation, to one group, as the comparison of AI-assisted and other
 * changes needs (FR-014). The fixing changes are not restricted: a fix counts
 * whoever opened the fixing change, so the changes cannot be filtered before
 * the call.
 *
 * @param facts - The changes and the fix and revert links between them.
 * @param window - The window, as `windowEndingAt` gives it.
 * @param inGroup - Whether a change belongs to the counted group; by default every change does.
 * @returns The metric with the changes under observation.
 */
export function followUpFixRate(
  facts: Pick<Facts, 'changes' | 'changeFixLinks'>,
  window: MetricWindow,
  inGroup: (change: ChangeFact) => boolean = () => true,
): FollowUpFixRateMetric {
  const asOf = window.to;
  const merged = facts.changes.filter(
    (change) => change.mergedAt.getTime() <= asOf.getTime(),
  );
  const fixed = fixedChangeNumbers(merged, facts.changeFixLinks);
  const counted = withoutBotChanges(merged).filter(inGroup);
  const sample = counted.filter((change) =>
    isInWindow(window, observationEnd(change)),
  );
  const underObservation = counted.filter((change) =>
    isUnderObservation(change, asOf),
  );

  const fixedCountOf = (items: readonly ChangeFact[]) =>
    items.filter((change) => isFollowedByFix(change, fixed)).length;
  const rateOf = (items: readonly ChangeFact[]) =>
    fixedCountOf(items) / items.length;
  return {
    ...headline(sample.length, () => rateOf(sample)),
    unit: 'ratio',
    sampleSize: sample.length,
    sampleOf: 'changes',
    attribution: followUpFixRateDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, observationEnd).map((items, index) =>
      trendBucket(window.buckets[index], items.length, () => rateOf(items)),
    ),
    underObservation: {
      count: underObservation.length,
      alreadyFixed: fixedCountOf(underObservation),
    },
  };
}
