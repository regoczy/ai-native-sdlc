import type { TrendBucket } from '@ai-native-sdlc/contracts';

/** The width of the drawing area, in SVG user units. */
export const CHART_WIDTH = 300;

/** The height of the drawing area, in SVG user units. */
export const CHART_HEIGHT = 100;

/** The space above the highest point, so that a point is not cut off. */
const TOP_MARGIN = 6;

/** The space below the zero line, so that a point at zero is not cut off. */
const BOTTOM_MARGIN = 4;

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
