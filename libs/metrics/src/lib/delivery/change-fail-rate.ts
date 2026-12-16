import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import { failedRunNumbers, isFailedDeployment } from '../derived-delivery';
import type { DeploymentFact, Facts } from '../facts';
import {
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  type MetricWindow,
} from '../windows';

/**
 * The published definition of change fail rate (FR-006).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md "Incident", "A deployment that
 * fixes an incident and then fails itself", and "Window attribution";
 * data-model.md "Derived values" and "Metric inputs"; research.md R9.
 */
export const changeFailRateDefinition = {
  name: 'Change fail rate',
  calculation:
    'Number of failed deployments in the window divided by the number of deployments in the window. A deployment is failed when at least one incident names it as the deployment that caused it.',
  countedEvents:
    'Successful runs of the production deployment workflow in the window, planned and unplanned, including runs whose deployment record is missing or invalid. An unplanned deployment that causes an incident itself counts as failed. Incidents that name no deployment, or a deployment that is not stored, mark no deployment as failed.',
  attribution: {
    basis: 'deployment_time',
    rule: 'Time of the deployment',
  },
  limitations: [
    'A failure counts only when someone opens an incident that names the deployment, so a failure without an incident is not seen.',
    'An incident can be opened long after its deployment, so the value of a past window can rise later.',
    'Open incidents count: a deployment is failed from the moment its incident is opened.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'dora',
} as const satisfies MetricDefinition;

/**
 * Change fail rate in a window: failed deployments as a share of all
 * deployments, with its trend (FR-001, FR-004).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Metric inputs" and
 * "Derived values", and plan.md "Window attribution". The sample is every
 * deployment in the window, whatever its record status and type. A
 * deployment is failed when at least one incident, open or closed, names its
 * run number; several incidents of one deployment count it once. An
 * unplanned deployment that causes an incident itself is failed like any
 * other (spec.md, edge cases). The value is a ratio from 0 to 1.
 *
 * @param facts - The deployments and the incidents.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric as the dashboard response carries it.
 */
export function changeFailRate(
  facts: Pick<Facts, 'deployments' | 'incidents'>,
  window: MetricWindow,
): Metric {
  const failedRuns = failedRunNumbers(facts.incidents);
  const sample = facts.deployments.filter((deployment) =>
    isInWindow(window, deployment.deployedAt),
  );

  const rateOf = (items: readonly DeploymentFact[]) =>
    items.filter((item) => isFailedDeployment(item, failedRuns)).length /
    items.length;
  return {
    ...headline(sample.length, () => rateOf(sample)),
    unit: 'ratio',
    sampleSize: sample.length,
    sampleOf: 'deployments',
    attribution: changeFailRateDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (item) => item.deployedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => rateOf(items)),
    ),
  };
}
