import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { TrendBucket } from '@ai-native-sdlc/contracts';
import { CHART_HEIGHT, CHART_WIDTH, layoutTrend } from './trend-layout';

/** The format of a bucket's day: month and day, in UTC. */
const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * Formats the period of a trend bucket.
 *
 * @param bucket - The bucket, with its first and last day as dates.
 * @returns The day of a daily bucket, for example `Dec 3`, or the first and
 * last day of a longer bucket, for example `Nov 30 – Dec 6`.
 */
export function formatBucketPeriod(
  bucket: Pick<TrendBucket, 'from' | 'to'>,
): string {
  const from = dayFormat.format(new Date(`${bucket.from}T00:00:00Z`));
  if (bucket.from === bucket.to) {
    return from;
  }
  return `${from} – ${dayFormat.format(new Date(`${bucket.to}T00:00:00Z`))}`;
}

/** One row of the data table. */
interface TrendRow {
  readonly period: string;
  readonly value: string;
  readonly sampleSize: number;
  readonly notes: string;
}

/**
 * Draws the trend of one metric as one SVG series, and offers the same data as
 * a table.
 *
 * @remarks
 * Follows FR-003 and research.md R16. A bucket whose sample is below the
 * minimum sample size is drawn de-emphasized: a hollow point and a dashed,
 * faint line. An empty bucket is a gap in the line. A partial bucket, shorter
 * than the others or still in progress, has a shaded band behind it. The
 * table lists every bucket with its period, value, sample size, and these
 * marks in words. The caller formats the values, because the unit of a bucket
 * can differ from the unit of the metric: the buckets of deployment frequency
 * count deployments (contracts/dashboard-api.md, "Rules"). The shapes are
 * laid out by the pure `layoutTrend` of `trend-layout.ts`.
 */
@Component({
  selector: 'app-trend-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trend-chart.component.html',
})
export class TrendChartComponent {
  /** The buckets of the trend, oldest first, from the dashboard response. */
  readonly buckets = input.required<readonly TrendBucket[]>();

  /** The name of the chart, for example "Change lead time trend". */
  readonly label = input.required<string>();

  /** Formats a bucket value with its unit, for example `18.5 h`. */
  readonly formatValue = input.required<(value: number) => string>();

  /** The width of the drawing area, for the template. */
  protected readonly width = CHART_WIDTH;

  /** The height of the drawing area, for the template. */
  protected readonly height = CHART_HEIGHT;

  /** The shapes of the chart. */
  protected readonly geometry = computed(() => layoutTrend(this.buckets()));

  /** The points of the buckets that have a value. */
  protected readonly drawnPoints = computed(() =>
    this.geometry().points.filter((point) => point !== null),
  );

  /** Whether any bucket is de-emphasized, so that the legend names the mark. */
  protected readonly hasLowSample = computed(() =>
    this.buckets().some((bucket) => bucket.value !== null && bucket.lowSample),
  );

  /** Whether any bucket is empty, so that the legend names the gap. */
  protected readonly hasEmpty = computed(() =>
    this.buckets().some((bucket) => bucket.value === null),
  );

  /** Whether any bucket is partial, so that the legend names the band. */
  protected readonly hasPartial = computed(() =>
    this.buckets().some((bucket) => bucket.partial),
  );

  /** The rows of the data table, oldest first. */
  protected readonly rows = computed(() =>
    this.buckets().map((bucket): TrendRow => {
      const notes: string[] = [];
      if (bucket.value !== null && bucket.lowSample) {
        notes.push('low sample');
      }
      if (bucket.partial) {
        notes.push('partial period');
      }
      return {
        period: formatBucketPeriod(bucket),
        value:
          bucket.value === null ? 'no data' : this.formatValue()(bucket.value),
        sampleSize: bucket.sampleSize,
        notes: notes.join(', '),
      };
    }),
  );
}
