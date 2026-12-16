import type { ChangeFact, DeploymentFact, IncidentFact } from './facts';

/**
 * Why the link from an incident to the deployment that caused it is broken.
 *
 * @remarks
 * `missing`: the incident names no deployment (the field is missing or
 * unreadable). `unknown`: it names a run number that no stored deployment
 * has. The dashboard reports the two cases as separate data-quality warnings
 * (contracts/dashboard-api.md, `DataQualityCode`).
 */
export type IncidentLinkProblem = 'missing' | 'unknown';

/**
 * The run numbers of the failed deployments.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values". A
 * deployment is failed when at least one incident names its run number as
 * the cause. The set may hold run numbers that no stored deployment has;
 * those incidents have a broken link (see {@link incidentLinkProblem}).
 *
 * @param incidents - All incidents.
 * @returns The run numbers that at least one incident names as its cause.
 */
export function failedRunNumbers(
  incidents: readonly IncidentFact[],
): ReadonlySet<number> {
  const runNumbers = new Set<number>();
  for (const incident of incidents) {
    if (incident.causedByRunNumber !== null) {
      runNumbers.add(incident.causedByRunNumber);
    }
  }
  return runNumbers;
}

/**
 * Whether a deployment is failed: at least one incident names it as the
 * cause.
 *
 * @param deployment - The deployment.
 * @param failedRuns - The result of {@link failedRunNumbers} for all incidents.
 * @returns `true` if the deployment is failed.
 */
export function isFailedDeployment(
  deployment: DeploymentFact,
  failedRuns: ReadonlySet<number>,
): boolean {
  return failedRuns.has(deployment.runNumber);
}

/**
 * Why the link of an incident to its causing deployment is broken, if it is.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values". An
 * incident with a broken link is excluded from change fail rate and failed
 * deployment recovery time.
 *
 * @param incident - The incident.
 * @param deploymentRunNumbers - The run numbers of all stored deployments.
 * @returns `missing` or `unknown` for a broken link, `null` for a valid one.
 */
export function incidentLinkProblem(
  incident: IncidentFact,
  deploymentRunNumbers: ReadonlySet<number>,
): IncidentLinkProblem | null {
  if (incident.causedByRunNumber === null) {
    return 'missing';
  }
  return deploymentRunNumbers.has(incident.causedByRunNumber)
    ? null
    : 'unknown';
}

/**
 * Whether the link of an unplanned deployment to the incident it resolves is
 * broken.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values". The link
 * is broken when the incident number names no stored incident. Only an
 * unplanned deployment has such a link, so the result is `false` for every
 * other deployment. A deployment with a broken link is excluded from
 * deployment rework rate.
 *
 * @param deployment - The deployment.
 * @param incidentNumbers - The issue numbers of all stored incidents.
 * @returns `true` if the deployment is unplanned and its link is broken.
 */
export function isUnplannedLinkBroken(
  deployment: DeploymentFact,
  incidentNumbers: ReadonlySet<number>,
): boolean {
  return (
    deployment.type === 'unplanned' &&
    !incidentNumbers.has(deployment.resolvesIncidentNumber)
  );
}

/**
 * Whether a change is awaiting deployment: no deployment has brought it to
 * production yet.
 *
 * @remarks
 * Rule: specs/001-delivery-metrics/data-model.md, "Derived values".
 *
 * @param change - The change.
 * @returns `true` if the change has no first deployment.
 */
export function isAwaitingDeployment(change: ChangeFact): boolean {
  return change.firstDeploymentRunNumber === null;
}

/**
 * Whether a change was opened by a bot.
 *
 * @remarks
 * Bot changes are left out of every metric and reported as one count
 * (FR-021, data-model.md "Derived values").
 *
 * @param change - The change.
 * @returns `true` if the author type of the change is `bot`.
 */
export function isBotChange(change: ChangeFact): boolean {
  return change.authorType === 'bot';
}

/**
 * The changes that the metrics count: every change not opened by a bot.
 *
 * @remarks
 * FR-021. The order of the changes is kept.
 *
 * @param changes - All changes.
 * @returns The changes whose author type is `person` or `agent`.
 */
export function withoutBotChanges(
  changes: readonly ChangeFact[],
): ChangeFact[] {
  return changes.filter((change) => !isBotChange(change));
}
