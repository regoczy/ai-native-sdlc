import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import { isUnplannedLinkBroken } from '../derived-delivery';
import type { DeploymentFact, Facts } from '../facts';
import {
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  type MetricWindow,
} from '../windows';

/**
 * The published definition of deployment rework rate (FR-006).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md "Deployment type", "A deployment
 * that fixes an incident and then fails itself", "Broken incident or
 * deployment links", and "Window attribution"; data-model.md "Derived
 * values" and "Metric inputs"; plan.md "Deployment record".
 */
export const deploymentReworkRateDefinition = {
  name: 'Deployment rework rate',
  calculation:
    'Number of unplanned deployments in the window divided by the number of deployments in the window that have complete deployment data. An unplanned deployment is one made to resolve an incident.',
  countedEvents:
    'Successful runs of the production deployment workflow in the window whose deployment record is valid. A deployment whose record is missing or invalid is left out, because its type is not known. An unplanned deployment whose incident number names no stored incident is left out too. An unplanned deployment that causes an incident itself still counts as unplanned. Both exclusions are shown as data-quality warnings.',
  attribution: {
    basis: 'deployment_time',
    rule: 'Time of the deployment',
  },
  limitations: [
    'The type of a deployment is what the person who started it chose; an incident fixed by a planned deployment does not count as rework.',
    'Deployments without complete deployment data are left out, so the rate can rest on fewer deployments than deployment frequency.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'dora',
} as const satisfies MetricDefinition;

/**
 * Deployment rework rate in a window: unplanned deployments as a share of
 * the deployments with complete deployment data, with its trend (FR-001,
 * FR-004).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/data-model.md "Metric inputs" and
 * "Derived values", and plan.md "Window attribution" and "Deployment
 * record". The sample is every deployment in the window with a valid record,
 * except an unplanned deployment whose link to the incident it resolves is
 * broken. Whether the deployment caused an incident itself does not matter
 * (spec.md, edge cases). The value is a ratio from 0 to 1. A window with
 * deployments but none in the sample has the status `no_data`; the page
 * tells this case apart (contracts/dashboard-api.md).
 *
 * @param facts - The deployments and the incidents.
 * @param window - The window, as `windowEndingAt` gives it.
 * @returns The metric as the dashboard response carries it.
 */
export function deploymentReworkRate(
  facts: Pick<Facts, 'deployments' | 'incidents'>,
  window: MetricWindow,
): Metric {
  const incidentNumbers = new Set(
    facts.incidents.map((incident) => incident.issueNumber),
  );
  const sample = facts.deployments.filter(
    (deployment) =>
      isInWindow(window, deployment.deployedAt) &&
      deployment.recordStatus === 'valid' &&
      !isUnplannedLinkBroken(deployment, incidentNumbers),
  );

  const rateOf = (items: readonly DeploymentFact[]) =>
    items.filter((item) => item.type === 'unplanned').length / items.length;
  return {
    ...headline(sample.length, () => rateOf(sample)),
    unit: 'ratio',
    sampleSize: sample.length,
    sampleOf: 'deployments',
    attribution: deploymentReworkRateDefinition.attribution.basis,
    trend: itemsByBucket(window, sample, (item) => item.deployedAt).map(
      (items, index) =>
        trendBucket(window.buckets[index], items.length, () => rateOf(items)),
    ),
  };
}
