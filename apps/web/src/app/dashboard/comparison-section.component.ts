import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type {
  Comparison,
  ComparisonSection,
  Metric,
} from '@ai-native-sdlc/contracts';
import { metricDefinitions } from '@ai-native-sdlc/metrics/definitions';
import {
  formatMetricValue,
  formatSampleSize,
} from '../metric-card/metric-card.component';

/** The two metrics that the comparison covers. */
export type ComparedMetric = 'changeLeadTime' | 'followUpFixRate';

/** The text of a metric without a comparison group (FR-014, SC-008). */
export const noComparisonGroupText = 'no comparison group available';

/** The labels of the two groups, in the order the page shows them. */
export const groupLabels = {
  aiAssisted: 'AI-assisted',
  other: 'Other changes',
} as const;

/**
 * The unit and the scale of the bars of each compared metric.
 *
 * @remarks
 * From contracts/dashboard-api.md "Display of the comparison": change lead
 * time is in hours and its bars are scaled to the larger of the two values;
 * the follow-up fix rate is a ratio and its bars are scaled to 100%.
 */
const comparedMetrics: Readonly<
  Record<
    ComparedMetric,
    { readonly unit: Metric['unit']; readonly scale: 'larger' | 'ratio' }
  >
> = {
  changeLeadTime: { unit: 'hours', scale: 'larger' },
  followUpFixRate: { unit: 'ratio', scale: 'ratio' },
};

/** One group of an available comparison, as the chart shows it. */
export interface ComparisonBar {
  /** The key of the group. */
  readonly group: keyof typeof groupLabels;
  /** The name of the group, for example "AI-assisted". */
  readonly label: string;
  /** The value in the unit of the metric, for example `18.5 h`. */
  readonly value: string;
  /** The sample size in changes, for example `12 changes`. */
  readonly sampleSize: string;
  /** The length of the bar, in percent of the full width (0 to 100). */
  readonly width: number;
}

/** One group of a comparison without a comparison group: its sample size. */
export interface GroupSample {
  /** The key of the group. */
  readonly group: keyof typeof groupLabels;
  /** The name of the group, for example "AI-assisted". */
  readonly label: string;
  /** The sample size in changes, for example `0 changes`. */
  readonly sampleSize: string;
}

/** What the page shows for one compared metric. */
export type ComparisonView =
  | { readonly status: 'available'; readonly bars: readonly ComparisonBar[] }
  | {
      readonly status: 'no_comparison_group';
      readonly reason: string;
      readonly samples: readonly GroupSample[];
    };

/**
 * The length of a bar in percent of the full width.
 *
 * @param value - The value of the group.
 * @param full - The value that fills the full width.
 * @returns The length, between 0 and 100; 0 when `full` is not positive.
 */
function barWidth(value: number, full: number): number {
  return full > 0 ? Math.min(100, Math.max(0, (value / full) * 100)) : 0;
}

/**
 * Prepares what the page shows for one compared metric.
 *
 * @remarks
 * Follows contracts/dashboard-api.md "Display of the comparison". An
 * `available` comparison gives one bar per group, AI-assisted first, with
 * its value in the unit of the metric and its sample size; a comparison
 * without a comparison group gives the reason of the response and the
 * sample sizes of both groups, and no bars, so that no chart is drawn.
 *
 * @param metric - Which metric the comparison is of.
 * @param comparison - The comparison of the metric from the dashboard response.
 * @returns The bars of the chart, or the reason and the sample sizes.
 */
export function comparisonView(
  metric: ComparedMetric,
  comparison: Comparison,
): ComparisonView {
  const groups = ['aiAssisted', 'other'] as const;
  if (comparison.status === 'no_comparison_group') {
    return {
      status: 'no_comparison_group',
      reason: comparison.reason,
      samples: groups.map((group) => ({
        group,
        label: groupLabels[group],
        sampleSize: formatSampleSize(comparison.sampleSizes[group], 'changes'),
      })),
    };
  }
  const { unit, scale } = comparedMetrics[metric];
  const full =
    scale === 'ratio'
      ? 1
      : Math.max(comparison.aiAssisted.value, comparison.other.value);
  return {
    status: 'available',
    bars: groups.map((group) => ({
      group,
      label: groupLabels[group],
      value: formatMetricValue(comparison[group].value, unit),
      sampleSize: formatSampleSize(comparison[group].sampleSize, 'changes'),
      width: barWidth(comparison[group].value, full),
    })),
  };
}

/**
 * Shows the comparison of AI-assisted and other changes: change lead time
 * and follow-up fix rate (FR-014, FR-016, SC-008).
 *
 * @remarks
 * Each metric follows its own status, so one metric can show its chart while
 * the other shows "no comparison group available" ({@link comparisonView}).
 * The chart is two bars in HTML and CSS; the value and the sample size of
 * each group are shown as text beside its bar, and the bars are hidden from
 * assistive technology because they only repeat them. The correlation note of
 * the response is always shown.
 */
@Component({
  selector: 'app-comparison-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './comparison-section.component.html',
})
export class ComparisonSectionComponent {
  /** The comparison section of the dashboard response. */
  readonly comparison = input.required<ComparisonSection>();

  /** The text of a metric without a comparison group. */
  protected readonly noComparisonGroupText = noComparisonGroupText;

  /** The two compared metrics with their names and what the page shows. */
  protected readonly metrics = computed(() => {
    const comparison = this.comparison();
    return (['changeLeadTime', 'followUpFixRate'] as const).map((metric) => ({
      metric,
      name: metricDefinitions[metric].name,
      view: comparisonView(metric, comparison[metric]),
    }));
  });
}
