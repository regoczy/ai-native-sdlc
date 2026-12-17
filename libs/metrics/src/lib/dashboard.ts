import {
  aiWorkflowSchema,
  dataQualityCodeSchema,
  deliverySchema,
  MAX_DATA_QUALITY_REFS,
  traceabilitySchema,
  type DashboardContext,
  type DashboardResponse,
  type DataQualityCode,
  type DataQualityWarning,
  type WindowDays,
} from '@ai-native-sdlc/contracts';
import { aiAssistedShare } from './ai-workflow/ai-assisted-share';
import { aiReviewEscapeRate } from './ai-workflow/ai-review-escape-rate';
import { aiReviewFindings } from './ai-workflow/ai-review-findings';
import { followUpFixRate } from './ai-workflow/follow-up-fix-rate';
import { reviewFixRounds } from './ai-workflow/review-fix-rounds';
import { aiAssistedComparison } from './comparison';
import { changeFailRate } from './delivery/change-fail-rate';
import { changeLeadTime } from './delivery/change-lead-time';
import { deploymentFrequency } from './delivery/deployment-frequency';
import { deploymentReworkRate } from './delivery/deployment-rework-rate';
import { failedDeploymentRecoveryTime } from './delivery/failed-deployment-recovery-time';
import {
  incidentLinkProblem,
  isAwaitingDeployment,
  isBotChange,
  isUnplannedLinkBroken,
  withoutBotChanges,
} from './derived-delivery';
import {
  aiReviewRoundsByChange,
  hasIncompleteAiReviewData,
  isReviewedChange,
} from './derived-review';
import type {
  ChangeFact,
  DeploymentFact,
  Facts,
  IncidentFact,
  TraceabilitySnapshotFact,
} from './facts';
import { scenarioCoverage } from './traceability/scenario-coverage';
import { specReferenceShare } from './traceability/spec-reference-share';
import { isInWindow, windowEndingAt, type MetricWindow } from './windows';

/**
 * The part of the dashboard response that the metrics library calculates:
 * every section except `meta`.
 *
 * @remarks
 * The API adds `meta` from its configuration and the last collection run
 * (contracts/dashboard-api.md, "`GET /api/v1/dashboard`").
 */
export type DashboardMetrics = Omit<DashboardResponse, 'meta'>;

/** An item that a data-quality warning names, with the time that orders it. */
interface AffectedItem {
  /** The reference shown to visitors, for example `deploy-57` or `#142`. */
  readonly ref: string;
  /** The time by which the references are ordered, oldest first. */
  readonly time: Date;
  /** The run, issue, or pull request number, which orders items with the same time. */
  readonly number: number;
}

/**
 * The reference of a deployment in a data-quality warning.
 *
 * @param deployment - The deployment.
 * @returns The deployment as a warning names it, for example `deploy-57`.
 */
function deploymentItem(deployment: DeploymentFact): AffectedItem {
  return {
    ref: `deploy-${deployment.runNumber}`,
    time: deployment.deployedAt,
    number: deployment.runNumber,
  };
}

/**
 * The reference of an incident in a data-quality warning.
 *
 * @param incident - The incident.
 * @returns The incident as a warning names it, for example `#142`.
 */
function incidentItem(incident: IncidentFact): AffectedItem {
  return {
    ref: `#${incident.issueNumber}`,
    time: incident.openedAt,
    number: incident.issueNumber,
  };
}

/**
 * The reference of an unreadable AI review result in a data-quality warning:
 * its change.
 *
 * @param change - The change the AI review round belongs to.
 * @returns The change as a warning names it, for example `#116`, ordered by
 * its merge time.
 */
function changeItem(change: ChangeFact): AffectedItem {
  return {
    ref: `#${change.prNumber}`,
    time: change.mergedAt,
    number: change.prNumber,
  };
}

/**
 * The data-quality warnings that follow the window: those about deployment
 * records and links, and the one about unreadable AI review results.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Data
 * quality", and data-model.md "Derived values". The deployment warnings count
 * the deployments whose deployment time is in the window, and the incident
 * warnings the incidents opened in the window. `ai_review_result_unreadable`
 * counts the AI review rounds with a missing or invalid result block of the
 * reviewed changes merged in the window, and names each of their changes
 * once. A warning exists only for a problem that occurs; the warnings follow
 * the order of `DataQualityCode`, and the references of a warning are oldest
 * first and stop at {@link MAX_DATA_QUALITY_REFS}.
 *
 * @param facts - The changes, their AI review rounds, the deployments, and
 * the incidents.
 * @param window - The window.
 * @returns One warning per code that has affected items.
 */
function windowedDataQuality(
  facts: Pick<
    Facts,
    'changes' | 'aiReviewRounds' | 'deployments' | 'incidents'
  >,
  window: MetricWindow,
): DataQualityWarning[] {
  const runNumbers = new Set(
    facts.deployments.map((deployment) => deployment.runNumber),
  );
  const incidentNumbers = new Set(
    facts.incidents.map((incident) => incident.issueNumber),
  );
  const affected = new Map<DataQualityCode, AffectedItem[]>();
  const add = (code: DataQualityCode, item: AffectedItem) => {
    affected.set(code, [...(affected.get(code) ?? []), item]);
  };

  for (const deployment of facts.deployments) {
    if (!isInWindow(window, deployment.deployedAt)) {
      continue;
    }
    if (deployment.recordStatus === 'missing') {
      add('deployment_record_missing', deploymentItem(deployment));
    } else if (deployment.recordStatus === 'invalid') {
      add('deployment_record_invalid', deploymentItem(deployment));
    } else if (isUnplannedLinkBroken(deployment, incidentNumbers)) {
      add('unplanned_deployment_not_incident', deploymentItem(deployment));
    }
  }
  for (const incident of facts.incidents) {
    if (!isInWindow(window, incident.openedAt)) {
      continue;
    }
    const problem = incidentLinkProblem(incident, runNumbers);
    if (problem === 'missing') {
      add('incident_missing_deployment', incidentItem(incident));
    } else if (problem === 'unknown') {
      add('incident_unknown_deployment', incidentItem(incident));
    }
  }
  const roundsByChange = aiReviewRoundsByChange(facts.aiReviewRounds);
  for (const change of facts.changes) {
    if (
      !isInWindow(window, change.mergedAt) ||
      !isReviewedChange(change, roundsByChange)
    ) {
      continue;
    }
    for (const round of roundsByChange.get(change.prNumber) ?? []) {
      if (round.resultStatus !== 'valid') {
        add('ai_review_result_unreadable', changeItem(change));
      }
    }
  }

  return dataQualityCodeSchema.options.flatMap((code) => {
    const items = affected.get(code);
    if (items === undefined) {
      return [];
    }
    const ordered = [...items]
      .sort(
        (a, b) => a.time.getTime() - b.time.getTime() || a.number - b.number,
      )
      .map((item) => item.ref);
    // A change with several unreadable rounds is counted once per round and
    // named once.
    const refs = [...new Set(ordered)].slice(0, MAX_DATA_QUALITY_REFS);
    return [{ code, count: items.length, refs }];
  });
}

/**
 * The data-quality warnings about the traceability report.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Data
 * quality", and contracts/traceability-report.md "Consumer behavior". The
 * warnings describe the stored snapshot and do not follow the window.
 * `traceability_report_unavailable` has the count 1 and no references;
 * `unknown_scenario_id_in_tests` counts the unknown scenario IDs and names
 * them in character code order, at most {@link MAX_DATA_QUALITY_REFS}.
 *
 * @param snapshot - The snapshot, or `null` before the first report.
 * @returns The warnings that apply, in the order of `DataQualityCode`.
 */
function traceabilityDataQuality(
  snapshot: TraceabilitySnapshotFact | null,
): DataQualityWarning[] {
  if (snapshot === null) {
    return [];
  }
  const warnings: DataQualityWarning[] = [];
  if (!snapshot.reportAvailable) {
    warnings.push({
      code: 'traceability_report_unavailable',
      count: 1,
      refs: [],
    });
  }
  // The default sort compares UTF-16 code units: the character code order of
  // the traceability report, whatever order the facts come in.
  const unknownIds = [...new Set(snapshot.unknownScenarioIds)].sort();
  if (unknownIds.length > 0) {
    warnings.push({
      code: 'unknown_scenario_id_in_tests',
      count: unknownIds.length,
      refs: unknownIds.slice(0, MAX_DATA_QUALITY_REFS),
    });
  }
  return warnings;
}

/**
 * The context values of the dashboard response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Context",
 * and spec.md, edge cases. `botChangesExcluded` counts the bot changes merged
 * in the window (FR-021). `awaitingDeployment` lists every non-bot change
 * awaiting deployment, in ascending order, and `openIncidents` counts every
 * incident that is still open; neither depends on the window.
 * `changesWithoutAiReview` counts the non-bot changes merged in the window
 * that are not reviewed, and `changesWithIncompleteAiReviewData` the reviewed
 * changes merged in the window with incomplete AI review data.
 *
 * @param facts - The changes, their AI review rounds, and the incidents.
 * @param window - The window.
 * @returns The context values.
 */
function contextValues(
  facts: Pick<Facts, 'changes' | 'aiReviewRounds' | 'incidents'>,
  window: MetricWindow,
): DashboardContext {
  const nonBotChanges = withoutBotChanges(facts.changes);
  const awaiting = new Set(
    nonBotChanges.filter(isAwaitingDeployment).map((change) => change.prNumber),
  );
  const merged = nonBotChanges.filter((change) =>
    isInWindow(window, change.mergedAt),
  );
  const roundsByChange = aiReviewRoundsByChange(facts.aiReviewRounds);
  return {
    botChangesExcluded: facts.changes.filter(
      (change) => isBotChange(change) && isInWindow(window, change.mergedAt),
    ).length,
    awaitingDeployment: [...awaiting].sort((a, b) => a - b),
    changesWithoutAiReview: merged.filter(
      (change) => !isReviewedChange(change, roundsByChange),
    ).length,
    changesWithIncompleteAiReviewData: merged.filter((change) =>
      hasIncompleteAiReviewData(change, roundsByChange),
    ).length,
    openIncidents: facts.incidents.filter(
      (incident) => incident.closedAt === null,
    ).length,
  };
}

/**
 * The dashboard for one window: the delivery, AI workflow, and traceability
 * metrics, the comparison of AI-assisted and other changes, the context
 * values, and the data-quality warnings.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/research.md R15 and
 * contracts/dashboard-api.md, "`GET /api/v1/dashboard`". The function is pure:
 * it reads only its arguments and does not change them. Each metric leaves
 * the bot changes out itself (FR-021). Scenario coverage is a snapshot and
 * the same for every window.
 *
 * @param facts - The stored facts of the 120 days before `asOf` and the older
 * rows they refer to (data-model.md, "Facts read for the dashboard").
 * @param asOf - The end of the window: the completion time of the last
 * successful collection run, or the request time before the first one.
 * @param days - The length of the window.
 * @returns Every section of the dashboard response except `meta`.
 * @throws Error if a metric breaks the response schema, which is a defect of
 * the library.
 */
export function computeDashboard(
  facts: Facts,
  asOf: Date,
  days: WindowDays,
): DashboardMetrics {
  const window = windowEndingAt(asOf, days);
  return {
    // The metrics return the general metric type; the schema checks and
    // narrows each to its fixed unit, counted items, and attribution.
    delivery: deliverySchema.parse({
      changeLeadTime: changeLeadTime(facts, window),
      deploymentFrequency: deploymentFrequency(facts, window),
      failedDeploymentRecoveryTime: failedDeploymentRecoveryTime(facts, window),
      changeFailRate: changeFailRate(facts, window),
      deploymentReworkRate: deploymentReworkRate(facts, window),
    }),
    aiWorkflow: aiWorkflowSchema.parse({
      aiAssistedShare: aiAssistedShare(facts, window),
      aiReviewFindings: aiReviewFindings(facts, window),
      reviewFixRounds: reviewFixRounds(facts, window),
      aiReviewEscapeRate: aiReviewEscapeRate(facts, window),
      followUpFixRate: followUpFixRate(facts, window),
    }),
    traceability: traceabilitySchema.parse({
      specReferenceShare: specReferenceShare(facts, window),
      scenarioCoverage: scenarioCoverage(facts),
    }),
    comparison: aiAssistedComparison(facts, window),
    context: contextValues(facts, window),
    // Both lists follow the order of `DataQualityCode`, and the codes of the
    // traceability report are its last ones.
    dataQuality: [
      ...windowedDataQuality(facts, window),
      ...traceabilityDataQuality(facts.traceabilitySnapshot),
    ],
  };
}
