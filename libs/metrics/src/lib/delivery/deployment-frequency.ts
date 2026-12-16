import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import type { Facts } from '../facts';
import {
  countBucket,
  headline,
  isInWindow,
  itemsByBucket,
  type MetricWindow,
} from '../windows';

/** The number of days in a week. */
const WEEK_DAYS = 7;

/**
 * The published definition of deployment frequency (FR-006).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md "Deployment", data-model.md
 * "Metric inputs", and research.md R4, R9, and R11.
 */
export const deploymentFrequencyDefinition = {
  name: 'Deployment frequency',
  calculation:
    'Number of production deployments in the window, times 7, divided by the number of days in the window: deployments per week.',
  countedEvents:
    'Successful runs of the production deployment workflow in the window, planned and unplanned, including runs whose deployment record is missing or invalid.',
  attribution: {
    basis: 'deployment_time',
    rule: 'Time of the deployment',
  },
  limitations: [
    'Only runs of the production deployment workflow count; a release made in any other way is not seen.',
    'A deployment without a valid deployment record is placed in time by the last update of its workflow run.',
    'The window ends at the time of the last successful collection, so its last day is partial, but the rate divides by the full number of days.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'dora',
} as const satisfies MetricDefinition;

/**
 * Deployment frequency in a window: deployments per week, with its trend
 * (FR-001, FR-004).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Metric inputs",
 * research.md R4, and contracts/dashboard-api.md "Trend". The sample is every
 * deployment in the window, whatever its record status and type. The headline
 * follows the status rule of every metric; the value is the count times 7
 * divided by the window days. A trend bucket holds the number of deployments
 * in it, 0 included, and is never `lowSample`.
 *
 * @param facts - The deployments.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric as the dashboard response carries it.
 */
export function deploymentFrequency(
  facts: Pick<Facts, 'deployments'>,
  window: MetricWindow,
): Metric {
  const sample = facts.deployments.filter((deployment) =>
    isInWindow(window, deployment.deployedAt),
  );
  return {
    ...headline(sample.length, () => (sample.length * WEEK_DAYS) / window.days),
    unit: 'per_week',
    sampleSize: sample.length,
    sampleOf: 'deployments',
    attribution: deploymentFrequencyDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (item) => item.deployedAt).map(
      (items, index) => countBucket(window.buckets[index], items.length),
    ),
  };
}
