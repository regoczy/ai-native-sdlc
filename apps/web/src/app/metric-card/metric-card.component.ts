import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { Metric } from '@ai-native-sdlc/contracts';
import type { MetricDefinition, MetricOrigin } from '@ai-native-sdlc/metrics';
import { DefinitionPanelComponent } from './definition-panel.component';

/** The number format of metric values: at most one decimal. */
const numberFormat = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

/** The number format of ratios: a percentage with at most one decimal. */
const percentFormat = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** The number format of sample sizes: whole numbers with digit grouping. */
const countFormat = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

/** The smallest number that the one-decimal formats show other than zero. */
const SMALLEST_SHOWN = 0.1;

/**
 * Formats a number, and shows a positive number that would round to zero as
 * below the smallest shown step.
 *
 * @param value - The number to format.
 * @param format - The format of the number.
 * @param smallest - The smallest number that the format shows other than zero.
 * @returns The formatted number, or `<` and the smallest step, for example
 * `<0.1`, so that a positive value never reads as zero.
 */
function formatAboveZero(
  value: number,
  format: Intl.NumberFormat,
  smallest: number,
): string {
  // The formats round half away from zero, so a value below half of the
  // smallest step shows as zero.
  return value > 0 && value < smallest / 2
    ? `<${format.format(smallest)}`
    : format.format(value);
}

/**
 * Formats a metric value in its unit.
 *
 * @remarks
 * Hours, deployments per week, and findings or rounds per change keep at most
 * one decimal and name their unit; a ratio is shown as a percentage with at
 * most one decimal. A positive value that would round to zero is shown as
 * below the smallest step, for example `<0.1 h`, so that it does not read as
 * zero.
 *
 * @param value - The value of the metric.
 * @param unit - The unit of the value, as the dashboard response names it.
 * @returns The value with its unit, for example `18.5 h` or `12.5%`.
 */
export function formatMetricValue(value: number, unit: Metric['unit']): string {
  switch (unit) {
    case 'hours':
      return `${formatAboveZero(value, numberFormat, SMALLEST_SHOWN)} h`;
    case 'per_week':
      return `${formatAboveZero(value, numberFormat, SMALLEST_SHOWN)} per week`;
    case 'ratio':
      // 0.1% is the ratio 0.001.
      return formatAboveZero(value, percentFormat, SMALLEST_SHOWN / 100);
    case 'per_change':
      return `${formatAboveZero(value, numberFormat, SMALLEST_SHOWN)} per change`;
  }
}

/** The name of one counted item, by the `sampleOf` of the dashboard response. */
const sampleItemNames: Readonly<
  Record<Metric['sampleOf'], { readonly one: string; readonly other: string }>
> = {
  changes: { one: 'change', other: 'changes' },
  deployments: { one: 'deployment', other: 'deployments' },
  incidents: { one: 'incident', other: 'incidents' },
  scenarios: { one: 'scenario', other: 'scenarios' },
};

/**
 * Formats a sample size with what it counts (FR-004).
 *
 * @param sampleSize - The number of items in the sample.
 * @param sampleOf - What the sample counts, as the dashboard response names it.
 * @returns The count and the item name, for example `1 incident` or
 * `12 deployments`.
 */
export function formatSampleSize(
  sampleSize: number,
  sampleOf: Metric['sampleOf'],
): string {
  const names = sampleItemNames[sampleOf];
  return `${countFormat.format(sampleSize)} ${sampleSize === 1 ? names.one : names.other}`;
}

/** The label of a metric's origin on its card. */
export const originLabels: Readonly<Record<MetricOrigin, string>> = {
  dora: 'DORA',
  project_specific: 'Project-specific',
};

/**
 * Shows one metric: its name, its value or the reason it has none, its sample
 * size, and whether it is a DORA metric or project-specific.
 *
 * @remarks
 * The status of the metric decides what the card shows (FR-005,
 * contracts/dashboard-api.md "Rules"): `ok` shows the value formatted by its
 * unit; `insufficient_data` shows "insufficient data" and no value; `no_data`
 * shows the text that the caller gives, because only the page knows why the
 * metric has no data. Every state shows the sample size with what it counts
 * (FR-004). Content that the caller places in the card, such as the trend
 * chart of the metric, appears below the sample size. The definition of the
 * metric opens in place from the card with one interaction (FR-006).
 */
@Component({
  selector: 'app-metric-card',
  imports: [DefinitionPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './metric-card.component.html',
})
export class MetricCardComponent {
  /** The metric from the dashboard response. */
  readonly metric = input.required<Metric>();

  /** The published definition of the metric, from `libs/metrics`. */
  readonly definition = input.required<MetricDefinition>();

  /**
   * The text shown instead of a value when the metric has no data, for
   * example "no deployments in this period".
   */
  readonly noDataText = input.required<string>();

  /** The value with its unit, or `null` when the status is not `ok`. */
  protected readonly value = computed(() => {
    const { status, value, unit } = this.metric();
    return status === 'ok' && value !== null
      ? formatMetricValue(value, unit)
      : null;
  });

  /** The sample size with what it counts. */
  protected readonly sampleSize = computed(() =>
    formatSampleSize(this.metric().sampleSize, this.metric().sampleOf),
  );

  /** "DORA" or "Project-specific". */
  protected readonly originLabel = computed(
    () => originLabels[this.definition().origin],
  );
}
