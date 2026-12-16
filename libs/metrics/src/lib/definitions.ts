import type { Delivery } from '@ai-native-sdlc/contracts';
import type { MetricDefinition } from './definition';
import { changeFailRateDefinition } from './delivery/change-fail-rate';
import { changeLeadTimeDefinition } from './delivery/change-lead-time';
import { deploymentFrequencyDefinition } from './delivery/deployment-frequency';
import { deploymentReworkRateDefinition } from './delivery/deployment-rework-rate';
import { failedDeploymentRecoveryTimeDefinition } from './delivery/failed-deployment-recovery-time';

/**
 * The published definitions of the dashboard metrics, keyed by the metric
 * names of the dashboard response (FR-006).
 *
 * @remarks
 * The definitions are not part of the API response; the page imports this
 * registry and looks a definition up by the name under which the response
 * carries the metric (contracts/dashboard-api.md, "Rules"). Each definition
 * lives next to its calculation. T059 adds the AI workflow and traceability
 * metrics.
 */
export const metricDefinitions = {
  changeLeadTime: changeLeadTimeDefinition,
  deploymentFrequency: deploymentFrequencyDefinition,
  failedDeploymentRecoveryTime: failedDeploymentRecoveryTimeDefinition,
  changeFailRate: changeFailRateDefinition,
  deploymentReworkRate: deploymentReworkRateDefinition,
} as const satisfies { readonly [Name in keyof Delivery]: MetricDefinition };

/** The name of a metric as the dashboard response carries it. */
export type MetricName = keyof typeof metricDefinitions;
