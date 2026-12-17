import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { Traceability } from '@ai-native-sdlc/contracts';
import { metricDefinitions } from '@ai-native-sdlc/metrics/definitions';
import {
  formatMetricValue,
  MetricCardComponent,
} from '../metric-card/metric-card.component';
import { TrendChartComponent } from '../trend-chart/trend-chart.component';

/** The scenario coverage metric of the dashboard response. */
type ScenarioCoverage = Traceability['scenarioCoverage'];

/**
 * The text of the spec reference share for `no_data`, from
 * contracts/dashboard-api.md "Rules".
 */
export const specReferenceShareNoDataText = 'no changes merged in this period';

/**
 * Chooses the text of scenario coverage for `no_data`, from
 * contracts/dashboard-api.md "Rules".
 *
 * @param coverage - The scenario coverage metric of the dashboard response.
 * @returns "no traceability report read yet" before the first report, and
 *   "no acceptance scenarios in the traceability report" when the report of
 *   the snapshot lists none.
 */
export function scenarioCoverageNoDataText(coverage: ScenarioCoverage): string {
  return coverage.snapshot === null
    ? 'no traceability report read yet'
    : 'no acceptance scenarios in the traceability report';
}

/** The format of the creation time of a traceability report, in UTC. */
const snapshotTimeFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

/** The number of characters of a commit SHA that the page shows. */
const SHORT_SHA_LENGTH = 7;

/** One fact about the snapshot that the scenario coverage card shows. */
export interface SnapshotDetail {
  /** The key of the detail, unique within the card. */
  readonly id: 'commit' | 'generatedAt' | 'uncovered';
  /** What the detail is, for example "Commit". */
  readonly label: string;
  /** The formatted value. */
  readonly value: string;
}

/**
 * Lists what the scenario coverage card shows about its snapshot.
 *
 * @remarks
 * Follows contracts/dashboard-api.md "Rules": while a snapshot exists, the
 * card shows, whatever the status of the metric, the commit of the snapshot by
 * the first 7 characters of its SHA, the creation time of the report in UTC,
 * and the uncovered scenario IDs as plain text in the order of the response,
 * or "none". Before the first report there is no snapshot to describe.
 *
 * @param coverage - The scenario coverage metric of the dashboard response.
 * @returns The details in the order the card shows them; none before the
 *   first report.
 */
export function snapshotDetails(
  coverage: ScenarioCoverage,
): readonly SnapshotDetail[] {
  const { snapshot, uncoveredScenarioIds } = coverage;
  if (snapshot === null) {
    return [];
  }
  return [
    {
      id: 'commit',
      label: 'Commit',
      value: snapshot.commitSha.slice(0, SHORT_SHA_LENGTH),
    },
    {
      id: 'generatedAt',
      label: 'Report created',
      value: `${snapshotTimeFormat.format(new Date(snapshot.generatedAt))} UTC`,
    },
    {
      id: 'uncovered',
      label: 'Uncovered scenarios',
      value:
        uncoveredScenarioIds.length === 0
          ? 'none'
          : uncoveredScenarioIds.join(', '),
    },
  ];
}

/**
 * Formats the value of one trend bucket of the spec reference share.
 *
 * @remarks
 * Created once, so that the trend chart gets the same function on every
 * change detection.
 */
const formatRatio = (value: number): string =>
  formatMetricValue(value, 'ratio');

/**
 * Shows the traceability metrics: the spec reference share of the selected
 * window and the scenario coverage of main (FR-003, FR-013).
 *
 * @remarks
 * Each metric is a metric card with its definition panel. The spec reference
 * share counts the changes merged in the window and shows its trend chart
 * while it has trend buckets. Scenario coverage is a snapshot of main: it does
 * not follow the window, has no trend chart, and shows the commit and time of
 * its snapshot with the uncovered scenario IDs ({@link snapshotDetails}). The
 * card of a metric without data names what is missing.
 */
@Component({
  selector: 'app-traceability-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MetricCardComponent, TrendChartComponent],
  templateUrl: './traceability-section.component.html',
})
export class TraceabilitySectionComponent {
  /** The traceability section of the dashboard response. */
  readonly traceability = input.required<Traceability>();

  /** The published definitions of the two metrics. */
  protected readonly definitions = {
    specReferenceShare: metricDefinitions.specReferenceShare,
    scenarioCoverage: metricDefinitions.scenarioCoverage,
  } as const;

  /** The text of the spec reference share for `no_data`. */
  protected readonly specReferenceShareNoDataText =
    specReferenceShareNoDataText;

  /** The label of the trend chart of the spec reference share. */
  protected readonly specReferenceShareTrendLabel = `${metricDefinitions.specReferenceShare.name} trend`;

  /** The format of the trend values of the spec reference share. */
  protected readonly formatRatio = formatRatio;

  /** The text of scenario coverage for `no_data`. */
  protected readonly scenarioCoverageNoDataText = computed(() =>
    scenarioCoverageNoDataText(this.traceability().scenarioCoverage),
  );

  /** What the scenario coverage card shows about its snapshot. */
  protected readonly snapshotDetails = computed(() =>
    snapshotDetails(this.traceability().scenarioCoverage),
  );
}
