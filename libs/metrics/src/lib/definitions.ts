import type {
  AiWorkflow,
  Delivery,
  Traceability,
} from '@ai-native-sdlc/contracts';
import { aiAssistedShareDefinition } from './ai-workflow/ai-assisted-share';
import { aiReviewEscapeRateDefinition } from './ai-workflow/ai-review-escape-rate';
import { aiReviewFindingsDefinition } from './ai-workflow/ai-review-findings';
import { followUpFixRateDefinition } from './ai-workflow/follow-up-fix-rate';
import { reviewFixRoundsDefinition } from './ai-workflow/review-fix-rounds';
import type { MetricDefinition } from './definition';
import { changeFailRateDefinition } from './delivery/change-fail-rate';
import { changeLeadTimeDefinition } from './delivery/change-lead-time';
import { deploymentFrequencyDefinition } from './delivery/deployment-frequency';
import { deploymentReworkRateDefinition } from './delivery/deployment-rework-rate';
import { failedDeploymentRecoveryTimeDefinition } from './delivery/failed-deployment-recovery-time';
import { scenarioCoverageDefinition } from './traceability/scenario-coverage';
import { specReferenceShareDefinition } from './traceability/spec-reference-share';

/**
 * The published definitions of the dashboard metrics, keyed by the metric
 * names of the dashboard response (FR-006).
 *
 * @remarks
 * The definitions are not part of the API response; the page imports this
 * registry and looks a definition up by the name under which the response
 * carries the metric (contracts/dashboard-api.md, "Rules"). Each definition
 * lives next to its calculation. The registry has every metric of the
 * sections `delivery`, `aiWorkflow`, and `traceability`; the metric names are
 * unique across the sections.
 */
export const metricDefinitions = {
  changeLeadTime: changeLeadTimeDefinition,
  deploymentFrequency: deploymentFrequencyDefinition,
  failedDeploymentRecoveryTime: failedDeploymentRecoveryTimeDefinition,
  changeFailRate: changeFailRateDefinition,
  deploymentReworkRate: deploymentReworkRateDefinition,
  aiAssistedShare: aiAssistedShareDefinition,
  aiReviewFindings: aiReviewFindingsDefinition,
  reviewFixRounds: reviewFixRoundsDefinition,
  aiReviewEscapeRate: aiReviewEscapeRateDefinition,
  followUpFixRate: followUpFixRateDefinition,
  specReferenceShare: specReferenceShareDefinition,
  scenarioCoverage: scenarioCoverageDefinition,
} as const satisfies {
  readonly [
    Name in keyof Delivery | keyof AiWorkflow | keyof Traceability
  ]: MetricDefinition;
};

/** The name of a metric as the dashboard response carries it. */
export type MetricName = keyof typeof metricDefinitions;
