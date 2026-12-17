import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type {
  DashboardContext,
  DataQualityCode,
  DataQualityWarning,
} from '@ai-native-sdlc/contracts';

/**
 * The text of each data-quality warning: what is wrong and what it does to the
 * metrics.
 *
 * @remarks
 * The exclusions of the delivery warnings follow contracts/deployment-record.md
 * "Collection" and contracts/repository-conventions.md. A change with a
 * missing or unreadable AI review result has incomplete AI review data and is
 * left out of the findings average (data-model.md "Derived values"). The
 * warnings about the traceability report follow
 * contracts/traceability-report.md "Consumer behavior".
 */
const dataQualityTexts: Readonly<Record<DataQualityCode, string>> = {
  deployment_record_missing:
    'Deployments without a deployment record, left out of deployment rework rate',
  deployment_record_invalid:
    'Deployments with an invalid deployment record, left out of deployment rework rate',
  unplanned_deployment_not_incident:
    'Unplanned deployments that name an issue that is not an incident, left out of deployment rework rate',
  incident_missing_deployment:
    'Incidents that name no deployment, left out of change fail rate and failed deployment recovery time',
  incident_unknown_deployment:
    'Incidents that name an unknown deployment, left out of change fail rate and failed deployment recovery time',
  ai_review_result_unreadable:
    'Changes with a missing or unreadable AI review result, left out of AI review findings per reviewed change',
  traceability_report_unavailable:
    'No readable traceability report for the latest CI run on main, scenario coverage shows the snapshot of an older commit',
  unknown_scenario_id_in_tests:
    'Scenario IDs in test names that match no acceptance scenario, not counted in scenario coverage',
};

/**
 * Chooses the text of a data-quality warning.
 *
 * @param code - The code of the warning.
 * @returns The text of the warning.
 */
export function dataQualityText(code: DataQualityCode): string {
  return dataQualityTexts[code];
}

/**
 * Lists the references of a data-quality warning as plain text.
 *
 * @remarks
 * The response names at most 20 affected items. When the warning counts more,
 * the text says how many are not named.
 *
 * @param warning - The data-quality warning.
 * @returns The references, separated by commas, for example
 *   `deploy-57, #142 and 3 more`; an empty text when the warning names none.
 */
export function formatDataQualityRefs(warning: DataQualityWarning): string {
  const named = warning.refs.join(', ');
  const unnamed = warning.count - warning.refs.length;
  if (unnamed <= 0) {
    return named;
  }
  return named === '' ? `${unnamed} not named` : `${named} and ${unnamed} more`;
}

/**
 * Formats the pull requests awaiting deployment as plain text.
 *
 * @param numbers - The pull request numbers from the response.
 * @returns The numbers in ascending order, for example `#12, #15`, or "none".
 */
export function formatAwaitingDeployment(numbers: readonly number[]): string {
  if (numbers.length === 0) {
    return 'none';
  }
  return [...numbers]
    .sort((a, b) => a - b)
    .map((number) => `#${number}`)
    .join(', ');
}

/** What the template needs to show one data-quality warning. */
interface DataQualityWarningView {
  readonly code: DataQualityCode;
  readonly text: string;
  readonly count: number;
  readonly refs: string;
}

/**
 * Shows the context of the metrics: the changes awaiting deployment, the
 * excluded bot changes, the changes without an AI review, the changes with
 * incomplete AI review data, the open incidents, and the data-quality warnings
 * (FR-021).
 *
 * @remarks
 * The pull request numbers and the references of the warnings are plain text,
 * not links. The bot changes, the changes without an AI review, and the
 * changes with incomplete AI review data count those merged in the selected
 * window; the changes awaiting deployment and the open incidents describe the
 * moment of the data and do not follow the window (contracts/dashboard-api.md).
 */
@Component({
  selector: 'app-context-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './context-panel.component.html',
})
export class ContextPanelComponent {
  /** The context values of the dashboard response. */
  readonly context = input.required<DashboardContext>();

  /** The data-quality warnings of the dashboard response. */
  readonly dataQuality = input.required<readonly DataQualityWarning[]>();

  /** The pull requests awaiting deployment as plain text. */
  protected readonly awaitingDeployment = computed(() =>
    formatAwaitingDeployment(this.context().awaitingDeployment),
  );

  /** The data-quality warnings with their texts. */
  protected readonly warnings = computed(() =>
    this.dataQuality().map((warning): DataQualityWarningView => ({
      code: warning.code,
      text: dataQualityText(warning.code),
      count: warning.count,
      refs: formatDataQualityRefs(warning),
    })),
  );
}
