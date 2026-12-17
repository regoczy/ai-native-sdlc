import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import { incidentLinkProblem } from '../derived-delivery';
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
 * The published definition of failed deployment recovery time (FR-006).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md "Incident", "Incidents that are
 * still open", and "Window attribution"; data-model.md "Derived values" and
 * "Metric inputs"; research.md R9.
 */
export const failedDeploymentRecoveryTimeDefinition = {
  name: 'Failed deployment recovery time',
  calculation:
    'Median of the time, in hours, from the opening of an incident to its closing.',
  countedEvents:
    'Closed incidents whose causing deployment is in the window. Open incidents are left out and shown as a separate count. Incidents that name no deployment, or a deployment that is not stored, are left out.',
  attribution: {
    basis: 'deployment_time',
    rule: 'Time of the deployment that caused the incident',
  },
  limitations: [
    'Recovery ends when the incident issue is closed, so the time between the fix and the closing of the issue counts as well.',
    'An incident counts in the window of the deployment that caused it, so the value of a past window can change when one of its incidents is closed later.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'dora',
} as const satisfies MetricDefinition;

/** One incident of the sample: when its cause was deployed and how long it took to recover. */
interface Recovery {
  /** The time of the deployment that caused the incident. */
  readonly deployedAt: Date;
  /** The recovery time in hours. */
  readonly hours: number;
}

/**
 * Failed deployment recovery time in a window: the median, in hours, with its
 * trend (FR-001, FR-004).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Metric inputs" and
 * "Derived values", and plan.md "Window attribution". The sample is the closed
 * incidents with a valid link to a deployment in the window. An incident is
 * measured from `openedAt` to `closedAt` and placed at the `deployedAt` of
 * the deployment that caused it. An open incident is not measured, and an
 * incident with a broken link is not measured either. Several incidents of
 * one deployment are each measured.
 *
 * @param facts - The incidents and the deployments.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric as the dashboard response carries it.
 */
export function failedDeploymentRecoveryTime(
  facts: Pick<Facts, 'incidents' | 'deployments'>,
  window: MetricWindow,
): Metric {
  const deployedAtByRun = new Map(
    facts.deployments.map((deployment) => [
      deployment.runNumber,
      deployment.deployedAt,
    ]),
  );
  const runNumbers = new Set(deployedAtByRun.keys());
  const sample: Recovery[] = [];
  for (const incident of facts.incidents) {
    if (
      incident.closedAt === null ||
      incident.causedByRunNumber === null ||
      incidentLinkProblem(incident, runNumbers) !== null
    ) {
      continue;
    }
    const deployedAt = deployedAtByRun.get(incident.causedByRunNumber);
    if (deployedAt === undefined || !isInWindow(window, deployedAt)) {
      continue;
    }
    sample.push({
      deployedAt,
      hours:
        (incident.closedAt.getTime() - incident.openedAt.getTime()) / HOUR_MS,
    });
  }

  const hoursOf = (items: readonly Recovery[]) =>
    median(items.map((item) => item.hours));
  return {
    ...headline(sample.length, () => hoursOf(sample)),
    unit: 'hours',
    sampleSize: sample.length,
    sampleOf: 'incidents',
    attribution: failedDeploymentRecoveryTimeDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (item) => item.deployedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => hoursOf(items)),
    ),
  };
}
