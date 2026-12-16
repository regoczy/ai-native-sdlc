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
 * The text of each data-quality warning about deployment records and incident
 * links: what is wrong and which metrics leave the affected items out.
 *
 * @remarks
 * The exclusions follow contracts/deployment-record.md "Collection" and
 * contracts/repository-conventions.md. T063 adds the texts of the warnings of
 * the AI workflow and of traceability.
 */
const dataQualityTexts: Readonly<Partial<Record<DataQualityCode, string>>> = {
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
};

/**
 * Chooses the text of a data-quality warning.
 *
 * @param code - The code of the warning.
 * @returns The text of the warning, or the code itself for a warning that has
 *   no text yet.
 */
export function dataQualityText(code: DataQualityCode): string {
  return dataQualityTexts[code] ?? code;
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
 * Shows the context of the delivery metrics: the changes awaiting deployment,
 * the excluded bot changes, the open incidents, and the data-quality warnings
 * (FR-021).
 *
 * @remarks
 * The pull request numbers and the references of the warnings are plain text,
 * not links. The bot changes count those merged in the selected window
 * (FR-021); the changes awaiting deployment and the open incidents describe
 * the moment of the data and do not follow the window
 * (contracts/dashboard-api.md).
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
