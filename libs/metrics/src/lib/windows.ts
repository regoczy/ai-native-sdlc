import type { TrendBucket } from '@ai-native-sdlc/contracts';
import {
  MIN_SAMPLE_SIZE,
  statusForSampleSize,
  type MetricStatus,
  type WindowDays,
} from '@ai-native-sdlc/contracts/without-zod';

/** The length of a UTC day in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The number of days in a weekly trend bucket. */
const WEEK_DAYS = 7;

/**
 * One trend bucket of a window before its value is known: a run of whole UTC
 * days.
 */
export interface BucketSpan {
  /** The first day of the bucket, for example `2026-12-01`. */
  readonly from: string;
  /** The last day of the bucket, for example `2026-12-07`. */
  readonly to: string;
  /** Whether the bucket is shorter than the others or contains `asOf`. */
  readonly partial: boolean;
}

/**
 * The time window of a metric: the N UTC calendar days that end with the day
 * of `asOf` (research.md R4).
 *
 * @remarks
 * The last day is partial: the window ends at `asOf`, not at the end of its
 * day. An item belongs to the window when its attribution time lies between
 * `from` and `to`, both included.
 */
export interface MetricWindow {
  /** The length of the window in days. */
  readonly days: WindowDays;
  /** The start of the first day of the window, 00:00 UTC. */
  readonly from: Date;
  /** The end of the window: `asOf`. */
  readonly to: Date;
  /** `week` for the 90-day window and `day` otherwise. */
  readonly bucket: 'day' | 'week';
  /** The trend buckets of the window, oldest first. */
  readonly buckets: readonly BucketSpan[];
}

/**
 * The headline of a metric: its status and its value (FR-005).
 *
 * @remarks
 * `value` is a number only when the status is `ok`.
 */
export interface Headline {
  /** The status that the sample size gives. */
  readonly status: MetricStatus;
  /** The value of the metric; `null` unless the status is `ok`. */
  readonly value: number | null;
}

/**
 * The start of the UTC day that contains a point in time.
 *
 * @param time - Any point in time.
 * @returns 00:00 UTC of the same UTC day.
 */
function startOfUtcDay(time: Date): Date {
  return new Date(Math.floor(time.getTime() / DAY_MS) * DAY_MS);
}

/**
 * The calendar date of a day of the window, in ISO 8601 form.
 *
 * @param from - The start of the first day of the window.
 * @param dayIndex - The day, counted from 0 for the first day of the window.
 * @returns The date, for example `2026-12-01`.
 */
function dateOfDay(from: Date, dayIndex: number): string {
  return new Date(from.getTime() + dayIndex * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/**
 * The time window of N days that ends at `asOf`, with its trend buckets.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/research.md R4 and
 * contracts/dashboard-api.md, "Trend". The 7- and 30-day windows have one
 * bucket per day. The 90-day window has 13 buckets of 7 days, counted back
 * from the last day, so the oldest bucket covers 6 days. A bucket is
 * `partial` when it is shorter than the others, and the last bucket is
 * `partial` because it contains `asOf`.
 *
 * @param asOf - The end of the window: the completion time of the last
 * successful collection run, or the request time before the first one.
 * @param days - The length of the window.
 * @returns The window and its buckets.
 */
export function windowEndingAt(asOf: Date, days: WindowDays): MetricWindow {
  const from = new Date(startOfUtcDay(asOf).getTime() - (days - 1) * DAY_MS);
  const bucketDays = days === 90 ? WEEK_DAYS : 1;
  const buckets: BucketSpan[] = [];
  for (let last = days - 1; last >= 0; last -= bucketDays) {
    const first = Math.max(0, last - bucketDays + 1);
    buckets.unshift({
      from: dateOfDay(from, first),
      to: dateOfDay(from, last),
      partial: last - first + 1 < bucketDays || last === days - 1,
    });
  }
  return {
    days,
    from,
    to: new Date(asOf.getTime()),
    bucket: bucketDays === WEEK_DAYS ? 'week' : 'day',
    buckets,
  };
}

/**
 * Whether a point in time lies in the window.
 *
 * @param window - The window.
 * @param time - The attribution time of an item (plan.md "Window attribution").
 * @returns `true` if `time` is between the start of the window and `asOf`,
 * both included.
 */
export function isInWindow(window: MetricWindow, time: Date): boolean {
  const at = time.getTime();
  return at >= window.from.getTime() && at <= window.to.getTime();
}

/**
 * Sorts the items of a window into its trend buckets.
 *
 * @param window - The window.
 * @param items - The items; those outside the window are left out.
 * @param timeOf - The attribution time of an item.
 * @returns One array per bucket, in the order of `window.buckets`, each with
 * its items in their input order.
 */
export function itemsByBucket<T>(
  window: MetricWindow,
  items: readonly T[],
  timeOf: (item: T) => Date,
): T[][] {
  const result: T[][] = window.buckets.map(() => []);
  const firstDayOfBucket = window.buckets.map(
    (bucket) => Date.parse(bucket.from) - window.from.getTime(),
  );
  for (const item of items) {
    const time = timeOf(item);
    if (!isInWindow(window, time)) {
      continue;
    }
    const offset = startOfUtcDay(time).getTime() - window.from.getTime();
    let index = firstDayOfBucket.length - 1;
    while (firstDayOfBucket[index] > offset) {
      index--;
    }
    result[index].push(item);
  }
  return result;
}

/**
 * The headline status and value of a metric (FR-005).
 *
 * @remarks
 * A sample of 0 gives `no_data`, a sample below {@link MIN_SAMPLE_SIZE} gives
 * `insufficient_data`, and both have no value. `value` is called only when
 * the status is `ok`, so it never sees an empty sample.
 *
 * @param sampleSize - The number of items in the sample.
 * @param value - Calculates the value from the sample.
 * @returns The status, and the value if the status is `ok`.
 */
export function headline(sampleSize: number, value: () => number): Headline {
  const status = statusForSampleSize(sampleSize);
  return { status, value: status === 'ok' ? value() : null };
}

/**
 * One trend bucket of a metric whose value is calculated from a sample.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/research.md R4 and
 * contracts/dashboard-api.md, "Trend". A bucket keeps its value below the
 * minimum sample size and is marked `lowSample`, so that the chart can draw it
 * de-emphasized. A bucket with no items has no value: it is a gap.
 *
 * @param span - The bucket of the window.
 * @param sampleSize - The number of items in the bucket.
 * @param value - Calculates the value from the items; called only when the
 * bucket has items.
 * @returns The bucket as the dashboard response carries it.
 */
export function trendBucket(
  span: BucketSpan,
  sampleSize: number,
  value: () => number,
): TrendBucket {
  return {
    from: span.from,
    to: span.to,
    value: sampleSize === 0 ? null : value(),
    sampleSize,
    lowSample: sampleSize < MIN_SAMPLE_SIZE,
    partial: span.partial,
  };
}

/**
 * One trend bucket of a metric whose value is a count.
 *
 * @remarks
 * Deployment frequency is the only such metric: its bucket value is the
 * number of deployments, 0 included, and `lowSample` does not apply to it
 * (research.md R4, contracts/dashboard-api.md "Trend").
 *
 * @param span - The bucket of the window.
 * @param count - The number of items in the bucket.
 * @returns The bucket as the dashboard response carries it.
 */
export function countBucket(span: BucketSpan, count: number): TrendBucket {
  return {
    from: span.from,
    to: span.to,
    value: count,
    sampleSize: count,
    lowSample: false,
    partial: span.partial,
  };
}
