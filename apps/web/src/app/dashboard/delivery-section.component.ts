import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { Delivery, Metric } from '@ai-native-sdlc/contracts';
import {
  metricDefinitions,
  type MetricDefinition,
} from '@ai-native-sdlc/metrics/definitions';
import {
  formatMetricValue,
  formatSampleSize,
  MetricCardComponent,
} from '../metric-card/metric-card.component';
import { TrendChartComponent } from '../trend-chart/trend-chart.component';

/** The name of a delivery metric as the dashboard response carries it. */
export type DeliveryMetricName = keyof Delivery;

/** The text of every delivery metric when the window has no deployments. */
export const NO_DEPLOYMENTS_TEXT = 'no deployments in this period';

/**
 * The text of each delivery metric for `no_data` when the window has
 * deployments, from contracts/dashboard-api.md "Rules".
 *
 * @remarks
 * Deployment frequency and change fail rate count all deployments, so they
 * have no data only when the window has no deployments; their text is the
 * same as in that situation.
 */
const missingDataTexts: Readonly<Record<DeliveryMetricName, string>> = {
  changeLeadTime: 'no changes deployed in this period',
  deploymentFrequency: NO_DEPLOYMENTS_TEXT,
  failedDeploymentRecoveryTime: 'no resolved incidents in this period',
  changeFailRate: NO_DEPLOYMENTS_TEXT,
  deploymentReworkRate:
    'no deployments with complete deployment data in this period',
};

/**
 * Chooses the text that a delivery metric shows when it has no data.
 *
 * @remarks
 * Follows contracts/dashboard-api.md "Rules": when the window has no
 * deployments (the sample of deployment frequency is 0), all five metrics
 * show "no deployments in this period"; otherwise the text names what the
 * metric is missing.
 *
 * @param delivery - The delivery section of the dashboard response.
 * @param name - The metric whose text is chosen.
 * @returns The text that the metric card shows instead of a value.
 */
export function deliveryNoDataText(
  delivery: Delivery,
  name: DeliveryMetricName,
): string {
  return delivery.deploymentFrequency.sampleSize === 0
    ? NO_DEPLOYMENTS_TEXT
    : missingDataTexts[name];
}

/** One group of delivery metrics, in the order the page shows them. */
interface DeliveryGroupDefinition {
  readonly id: string;
  readonly title: string;
  readonly metrics: readonly DeliveryMetricName[];
}

/**
 * The two groups of the delivery metrics (FR-001): throughput and
 * instability.
 */
export const deliveryGroups: readonly DeliveryGroupDefinition[] = [
  {
    id: 'throughput',
    title: 'Delivery throughput',
    metrics: [
      'changeLeadTime',
      'deploymentFrequency',
      'failedDeploymentRecoveryTime',
    ],
  },
  {
    id: 'instability',
    title: 'Delivery instability',
    metrics: ['changeFailRate', 'deploymentReworkRate'],
  },
];

/**
 * Formats the value of one trend bucket of each delivery metric.
 *
 * @remarks
 * A bucket of deployment frequency counts the deployments of the bucket, not
 * deployments per week (contracts/dashboard-api.md "Rules"); every other
 * bucket has the unit of its metric. The functions are created once, so that
 * the trend chart gets the same function on every change detection.
 */
const trendValueFormats: Readonly<
  Record<DeliveryMetricName, (value: number) => string>
> = {
  changeLeadTime: (value) => formatMetricValue(value, 'hours'),
  deploymentFrequency: (value) => formatSampleSize(value, 'deployments'),
  failedDeploymentRecoveryTime: (value) => formatMetricValue(value, 'hours'),
  changeFailRate: (value) => formatMetricValue(value, 'ratio'),
  deploymentReworkRate: (value) => formatMetricValue(value, 'ratio'),
};

/** What the template needs to show one delivery metric. */
interface DeliveryMetricView {
  readonly name: DeliveryMetricName;
  readonly metric: Metric;
  readonly definition: MetricDefinition;
  readonly noDataText: string;
  readonly trendLabel: string;
  readonly formatTrendValue: (value: number) => string;
}

/** What the template needs to show one group of delivery metrics. */
interface DeliveryGroupView {
  readonly id: string;
  readonly title: string;
  readonly metrics: readonly DeliveryMetricView[];
}

/**
 * Shows the five DORA delivery metrics of the selected window, grouped as
 * throughput and instability (FR-001).
 *
 * @remarks
 * Each metric is a metric card with its trend chart and its definition panel.
 * The definitions come from the registry of `libs/metrics`, keyed by the
 * metric names of the response. The card of a metric without data shows the
 * text that {@link deliveryNoDataText} chooses. A metric without trend
 * buckets shows no chart.
 */
@Component({
  selector: 'app-delivery-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MetricCardComponent, TrendChartComponent],
  templateUrl: './delivery-section.component.html',
})
export class DeliverySectionComponent {
  /** The delivery section of the dashboard response. */
  readonly delivery = input.required<Delivery>();

  /** The groups with their metrics, in the order the page shows them. */
  protected readonly groups = computed(() => {
    const delivery = this.delivery();
    return deliveryGroups.map((group): DeliveryGroupView => ({
      id: group.id,
      title: group.title,
      metrics: group.metrics.map((name): DeliveryMetricView => {
        const definition = metricDefinitions[name];
        return {
          name,
          metric: delivery[name],
          definition,
          noDataText: deliveryNoDataText(delivery, name),
          trendLabel: `${definition.name} trend`,
          formatTrendValue: trendValueFormats[name],
        };
      }),
    }));
  });
}
