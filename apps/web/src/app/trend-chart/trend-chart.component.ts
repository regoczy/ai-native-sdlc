import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { TrendBucket } from '@ai-native-sdlc/contracts';

/** The width of the drawing area, in SVG user units. */
export const CHART_WIDTH = 300;

/** The height of the drawing area, in SVG user units. */
export const CHART_HEIGHT = 100;

/** The space above the highest point, so that a point is not cut off. */
const TOP_MARGIN = 6;

/** The space below the zero line, so that a point at zero is not cut off. */
const BOTTOM_MARGIN = 4;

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

/** One drawn point of the series. */
export interface TrendPoint {
  /** The horizontal centre of the bucket. */
  readonly x: number;
  /** The height of the value. */
  readonly y: number;
  /** Whether the bucket's sample is below the minimum sample size. */
  readonly lowSample: boolean;
}

/** One drawn line between the points of two neighbouring buckets. */
export interface TrendSegment {
  /** The horizontal position of the older end. */
  readonly x1: number;
  /** The height of the older end. */
  readonly y1: number;
  /** The horizontal position of the newer end. */
  readonly x2: number;
  /** The height of the newer end. */
  readonly y2: number;
  /** Whether either end of the line is a low-sample point. */
  readonly lowSample: boolean;
}

/** The horizontal extent of one partial bucket. */
export interface TrendBand {
  /** The left edge of the bucket. */
  readonly x: number;
  /** The width of the bucket. */
  readonly width: number;
}

/** The shapes of the chart, in SVG user units. */
export interface TrendGeometry {
  /** A point for every bucket with a value; `null` for an empty bucket. */
  readonly points: readonly (TrendPoint | null)[];
  /** The lines between neighbouring buckets that both have a value. */
  readonly segments: readonly TrendSegment[];
  /** A band behind every partial bucket. */
  readonly partialBands: readonly TrendBand[];
  /** The height of the zero line. */
  readonly baseline: number;
}

/**
 * Lays out the buckets of a trend as one series.
 *
 * @remarks
 * The buckets share the width equally, oldest on the left. The vertical scale
 * runs from zero to the largest value; metric values are never negative. An
 * empty bucket gets no point, and no line passes over it, so it shows as a
 * gap (FR-003, research.md R16).
 *
 * @param buckets - The buckets of the trend, oldest first.
 * @returns The points, lines, and partial bands of the chart.
 */
export function layoutTrend(buckets: readonly TrendBucket[]): TrendGeometry {
  const slot = CHART_WIDTH / Math.max(buckets.length, 1);
  const baseline = CHART_HEIGHT - BOTTOM_MARGIN;
  const max = Math.max(0, ...buckets.map((bucket) => bucket.value ?? 0));
  const scale = max > 0 ? (baseline - TOP_MARGIN) / max : 0;

  const points = buckets.map((bucket, index): TrendPoint | null =>
    bucket.value === null
      ? null
      : {
          x: (index + 0.5) * slot,
          y: baseline - bucket.value * scale,
          lowSample: bucket.lowSample,
        },
  );

  const segments: TrendSegment[] = [];
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    if (start && end) {
      segments.push({
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        lowSample: start.lowSample || end.lowSample,
      });
    }
  }

  const partialBands = buckets.flatMap((bucket, index) =>
    bucket.partial ? [{ x: index * slot, width: slot }] : [],
  );

  return { points, segments, partialBands, baseline };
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
 * count deployments (contracts/dashboard-api.md, "Rules").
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
