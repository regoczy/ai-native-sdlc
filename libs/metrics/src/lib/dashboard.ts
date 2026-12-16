import {
  dataQualityCodeSchema,
  deliverySchema,
  MAX_DATA_QUALITY_REFS,
  type DashboardContext,
  type DashboardResponse,
  type DataQualityCode,
  type DataQualityWarning,
  type WindowDays,
} from '@ai-native-sdlc/contracts';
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
import type { DeploymentFact, Facts, IncidentFact } from './facts';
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
  /** The run or issue number, which orders items with the same time. */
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
 * The data-quality warnings about deployment records and links in a window.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Data
 * quality", and data-model.md "Derived values". The deployment warnings count
 * the deployments whose deployment time is in the window, and the incident
 * warnings the incidents opened in the window. A warning exists only for a
 * problem that occurs; the warnings follow the order of `DataQualityCode`,
 * and the references of a warning are oldest first and stop at
 * {@link MAX_DATA_QUALITY_REFS}. T059 adds the warnings about AI review
 * results and the traceability report.
 *
 * @param facts - The deployments and the incidents.
 * @param window - The window.
 * @returns One warning per code that has affected items.
 */
function deliveryDataQuality(
  facts: Pick<Facts, 'deployments' | 'incidents'>,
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

  return dataQualityCodeSchema.options.flatMap((code) => {
    const items = affected.get(code);
    if (items === undefined) {
      return [];
    }
    const refs = [...items]
      .sort(
        (a, b) => a.time.getTime() - b.time.getTime() || a.number - b.number,
      )
      .slice(0, MAX_DATA_QUALITY_REFS)
      .map((item) => item.ref);
    return [{ code, count: items.length, refs }];
  });
}

/**
 * The delivery context values of the dashboard response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md and spec.md,
 * edge cases. `botChangesExcluded` counts the bot changes merged in the
 * window (FR-021). `awaitingDeployment` lists every non-bot change awaiting
 * deployment, in ascending order, and `openIncidents` counts every incident
 * that is still open; neither depends on the window.
 *
 * @param facts - The changes and the incidents.
 * @param window - The window.
 * @returns The context values.
 */
function deliveryContext(
  facts: Pick<Facts, 'changes' | 'incidents'>,
  window: MetricWindow,
): DashboardContext {
  const awaiting = new Set(
    withoutBotChanges(facts.changes)
      .filter(isAwaitingDeployment)
      .map((change) => change.prNumber),
  );
  return {
    botChangesExcluded: facts.changes.filter(
      (change) => isBotChange(change) && isInWindow(window, change.mergedAt),
    ).length,
    awaitingDeployment: [...awaiting].sort((a, b) => a - b),
    openIncidents: facts.incidents.filter(
      (incident) => incident.closedAt === null,
    ).length,
  };
}

/**
 * The dashboard for one window: the delivery metrics, the context values,
 * and the data-quality warnings.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/research.md R15 and
 * contracts/dashboard-api.md, "`GET /api/v1/dashboard`". The function is pure:
 * it reads only its arguments and does not change them. Each metric leaves
 * the bot changes out itself (FR-021).
 *
 * @param facts - The stored facts of the 120 days before `asOf` and the older
 * rows they refer to (data-model.md, "Facts read for the dashboard").
 * @param asOf - The end of the window: the completion time of the last
 * successful collection run, or the request time before the first one.
 * @param days - The length of the window.
 * @returns Every section of the dashboard response except `meta`.
 * @throws Error if a delivery metric breaks the response schema, which is a
 * defect of the library.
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
    context: deliveryContext(facts, window),
    dataQuality: deliveryDataQuality(facts, window),
  };
}
