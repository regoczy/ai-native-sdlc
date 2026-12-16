import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { Metric } from '@ai-native-sdlc/contracts';
import type { MetricDefinition, MetricOrigin } from '@ai-native-sdlc/metrics';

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

/**
 * Formats a metric value in its unit.
 *
 * @remarks
 * Hours, deployments per week, and findings or rounds per change keep at most
 * one decimal and name their unit; a ratio is shown as a percentage.
 *
 * @param value - The value of the metric.
 * @param unit - The unit of the value, as the dashboard response names it.
 * @returns The value with its unit, for example `18.5 h` or `12.5%`.
 */
export function formatMetricValue(value: number, unit: Metric['unit']): string {
  switch (unit) {
    case 'hours':
      return `${numberFormat.format(value)} h`;
    case 'per_week':
      return `${numberFormat.format(value)} per week`;
    case 'ratio':
      return percentFormat.format(value);
    case 'per_change':
      return `${numberFormat.format(value)} per change`;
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
 * (FR-004).
 */
@Component({
  selector: 'app-metric-card',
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
