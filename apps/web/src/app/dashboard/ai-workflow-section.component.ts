import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { AiWorkflow, Metric } from '@ai-native-sdlc/contracts';
import {
  metricDefinitions,
  type MetricDefinition,
} from '@ai-native-sdlc/metrics/definitions';
import {
  formatMetricValue,
  MetricCardComponent,
} from '../metric-card/metric-card.component';
import { TrendChartComponent } from '../trend-chart/trend-chart.component';

/** The name of an AI workflow metric as the dashboard response carries it. */
export type AiWorkflowMetricName = keyof AiWorkflow;

/**
 * The AI workflow metrics in the order the page shows them: the four metrics
 * of the AI review and of follow-up fixes, then the AI-assisted share, which
 * is context for the others (FR-008).
 */
export const aiWorkflowMetricOrder: readonly AiWorkflowMetricName[] = [
  'aiReviewFindings',
  'reviewFixRounds',
  'aiReviewEscapeRate',
  'followUpFixRate',
  'aiAssistedShare',
];

/**
 * The text of each AI workflow metric for `no_data`, from
 * contracts/dashboard-api.md "Rules".
 *
 * @remarks
 * Each metric names what its own sample is missing. The samples differ: AI
 * review findings leave out the changes with incomplete AI review data, and
 * the follow-up fix rate counts the changes whose observation period ended in
 * the window.
 */
export const aiWorkflowNoDataTexts: Readonly<
  Record<AiWorkflowMetricName, string>
> = {
  aiAssistedShare: 'no changes merged in this period',
  aiReviewFindings:
    'no reviewed changes with complete AI review data in this period',
  reviewFixRounds: 'no reviewed changes in this period',
  aiReviewEscapeRate: 'no reviewed changes in this period',
  followUpFixRate: 'no changes whose observation period ended in this period',
};

/** The number format of the counts in the details of a metric. */
const countFormat = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

/**
 * Formats the value of one trend bucket by the unit of its metric.
 *
 * @remarks
 * The functions are created once, so that the trend chart gets the same
 * function on every change detection.
 */
const trendValueFormats: Readonly<
  Record<AiWorkflow[AiWorkflowMetricName]['unit'], (value: number) => string>
> = {
  ratio: (value) => formatMetricValue(value, 'ratio'),
  per_change: (value) => formatMetricValue(value, 'per_change'),
};

/** One count that a metric card shows next to the value of its metric. */
export interface AiWorkflowDetail {
  /** The key of the detail, unique within its metric. */
  readonly id: string;
  /** What the count is, for example "Escaped findings". */
  readonly label: string;
  /** The formatted count. */
  readonly value: string;
}

/**
 * Lists the counts that the card of an AI workflow metric shows next to its
 * value.
 *
 * @remarks
 * Follows contracts/dashboard-api.md "Rules": the counts are shown whatever
 * the status of the metric, and the maximum of the review–fix rounds is left
 * out while it is `null`. AI review findings show the distribution by severity
 * (FR-009), where "no severity given" counts the findings without one;
 * review–fix rounds show the maximum (FR-010); the escape rate shows the
 * number of escaped findings (FR-011); the follow-up fix rate shows the
 * changes under observation and how many of them already have a fix (FR-012);
 * the AI-assisted share shows its count (FR-008).
 *
 * @param aiWorkflow - The AI workflow section of the dashboard response.
 * @param name - The metric whose details are listed.
 * @returns The details in the order the card shows them.
 */
export function aiWorkflowDetails(
  aiWorkflow: AiWorkflow,
  name: AiWorkflowMetricName,
): readonly AiWorkflowDetail[] {
  const detail = (
    id: string,
    label: string,
    count: number,
  ): AiWorkflowDetail => ({ id, label, value: countFormat.format(count) });

  switch (name) {
    case 'aiAssistedShare':
      return [
        detail(
          'count',
          'AI-assisted changes',
          aiWorkflow.aiAssistedShare.count,
        ),
      ];
    case 'aiReviewFindings': {
      const { high, medium, low, unspecified } =
        aiWorkflow.aiReviewFindings.bySeverity;
      return [
        detail('high', 'High severity', high),
        detail('medium', 'Medium severity', medium),
        detail('low', 'Low severity', low),
        detail('unspecified', 'No severity given', unspecified),
      ];
    }
    case 'reviewFixRounds': {
      const { max } = aiWorkflow.reviewFixRounds;
      return max === null ? [] : [detail('max', 'Maximum rounds', max)];
    }
    case 'aiReviewEscapeRate':
      return [
        detail(
          'findingCount',
          'Escaped findings',
          aiWorkflow.aiReviewEscapeRate.findingCount,
        ),
      ];
    case 'followUpFixRate': {
      const { count, alreadyFixed } =
        aiWorkflow.followUpFixRate.underObservation;
      return [
        detail('underObservation', 'Changes under observation', count),
        detail('alreadyFixed', 'Of them, already with a fix', alreadyFixed),
      ];
    }
  }
}

/** What the template needs to show one AI workflow metric. */
interface AiWorkflowMetricView {
  readonly name: AiWorkflowMetricName;
  readonly metric: Metric & { readonly trend: NonNullable<Metric['trend']> };
  readonly definition: MetricDefinition;
  readonly noDataText: string;
  readonly details: readonly AiWorkflowDetail[];
  readonly trendLabel: string;
  readonly formatTrendValue: (value: number) => string;
}

/**
 * Shows the AI workflow metrics of the selected window (FR-008 to FR-012).
 *
 * @remarks
 * Each metric is a metric card with the counts of {@link aiWorkflowDetails},
 * its trend chart (FR-003), and its definition panel. The definitions come
 * from the registry of `libs/metrics`, keyed by the metric names of the
 * response. The card of a metric without data shows the text of
 * {@link aiWorkflowNoDataTexts}. A metric without trend buckets shows no
 * chart. The AI-assisted share is the last card and is marked as context.
 */
@Component({
  selector: 'app-ai-workflow-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MetricCardComponent, TrendChartComponent],
  templateUrl: './ai-workflow-section.component.html',
})
export class AiWorkflowSectionComponent {
  /** The AI workflow section of the dashboard response. */
  readonly aiWorkflow = input.required<AiWorkflow>();

  /** The metrics in the order the page shows them. */
  protected readonly metrics = computed(() => {
    const aiWorkflow = this.aiWorkflow();
    return aiWorkflowMetricOrder.map((name): AiWorkflowMetricView => {
      const definition = metricDefinitions[name];
      const metric = aiWorkflow[name];
      return {
        name,
        metric,
        definition,
        noDataText: aiWorkflowNoDataTexts[name],
        details: aiWorkflowDetails(aiWorkflow, name),
        trendLabel: `${definition.name} trend`,
        formatTrendValue: trendValueFormats[metric.unit],
      };
    });
  });
}
