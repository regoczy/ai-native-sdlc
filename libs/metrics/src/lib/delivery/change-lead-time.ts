import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import { withoutBotChanges } from '../derived-delivery';
import type { Facts } from '../facts';
import { median } from '../median';
import {
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  type MetricWindow,
} from '../windows';

/** The length of an hour in milliseconds. */
const HOUR_MS = 60 * 60 * 1000;

/**
 * The published definition of change lead time (FR-006).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md "Change lead time" and
 * data-model.md "Metric inputs". The limitation of the author date is stated
 * as the spec requires.
 */
export const changeLeadTimeDefinition = {
  name: 'Change lead time',
  calculation:
    'Median of the time, in hours, from the author date of the earliest commit of a change to the deployment that first brings the change to production.',
  countedEvents:
    'Merged changes whose first production deployment is in the window. Changes opened by a bot are left out, and changes that are not deployed yet are listed as awaiting deployment.',
  attribution: {
    basis: 'deployment_time',
    rule: "Time of the change's first production deployment",
  },
  limitations: [
    'The start is the author date of the earliest commit. It survives rebases and squash merges, but the commit author can set or rewrite it.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'dora',
} as const satisfies MetricDefinition;

/** One change of the sample: when it was deployed and how long it took. */
interface LeadTime {
  /** The time of the change's first production deployment. */
  readonly deployedAt: Date;
  /** The lead time in hours. */
  readonly hours: number;
}

/**
 * Change lead time in a window: the median, in hours, with its trend
 * (FR-001, FR-004).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Metric inputs" and plan.md
 * "Window attribution". The sample is the non-bot changes whose first
 * deployment is in the window. A change is measured from
 * `firstCommitAuthoredAt` to the `deployedAt` of its first deployment. A
 * change that is awaiting deployment is not measured. A change whose first
 * deployment is not among `deployments` is not measured either; the foreign
 * key of data-model.md `change` rules this case out.
 *
 * @param facts - The changes and the deployments.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric as the dashboard response carries it.
 */
export function changeLeadTime(
  facts: Pick<Facts, 'changes' | 'deployments'>,
  window: MetricWindow,
): Metric {
  const deployedAtByRun = new Map(
    facts.deployments.map((deployment) => [
      deployment.runNumber,
      deployment.deployedAt,
    ]),
  );
  const sample: LeadTime[] = [];
  for (const change of withoutBotChanges(facts.changes)) {
    if (change.firstDeploymentRunNumber === null) {
      continue;
    }
    const deployedAt = deployedAtByRun.get(change.firstDeploymentRunNumber);
    if (deployedAt === undefined || !isInWindow(window, deployedAt)) {
      continue;
    }
    sample.push({
      deployedAt,
      hours:
        (deployedAt.getTime() - change.firstCommitAuthoredAt.getTime()) /
        HOUR_MS,
    });
  }

  const hoursOf = (items: readonly LeadTime[]) =>
    median(items.map((item) => item.hours));
  return {
    ...headline(sample.length, () => hoursOf(sample)),
    unit: 'hours',
    sampleSize: sample.length,
    sampleOf: 'changes',
    attribution: changeLeadTimeDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (item) => item.deployedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => hoursOf(items)),
    ),
  };
}
