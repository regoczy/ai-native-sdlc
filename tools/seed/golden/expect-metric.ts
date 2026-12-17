import type { Metric } from '@ai-native-sdlc/contracts';
import { expect } from 'vitest';
import { startOfUtcDay, type GoldenDataset } from './base';
import type { ExpectedMetric, ExpectedTrendBuckets } from './expected-delivery';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Checks a calculated metric against its hand-calculated values: the
 * headline, and every trend bucket, the empty ones included, with its
 * `partial` and `lowSample` flags.
 *
 * @param actual - The metric as `libs/metrics` calculates it.
 * @param expected - The hand-calculated values.
 * @param shape - The number of buckets of the window and its partial buckets.
 * @param isCount - Whether the bucket value is a count (deployment frequency):
 * an empty bucket then has the value 0, and no bucket is `lowSample`.
 * @param dayOffset - The day offset of a bucket date from the load day.
 */
export function expectMetric(
  actual: Metric,
  expected: ExpectedMetric,
  shape: ExpectedTrendBuckets,
  isCount: boolean,
  dayOffset: (date: string) => number,
): void {
  expect(actual.status).toBe(expected.status);
  expect(actual.sampleSize).toBe(expected.sampleSize);
  if (expected.value === null) {
    expect(actual.value).toBeNull();
  } else {
    expect(actual.value).toBeCloseTo(expected.value, 10);
  }
  const buckets = (actual.trend ?? []).map((bucket) => ({
    ...bucket,
    fromDay: dayOffset(bucket.from),
    toDay: dayOffset(bucket.to),
  }));
  expect(buckets).toHaveLength(shape.count);
  expect(
    buckets.filter((bucket) => bucket.partial).map((bucket) => bucket.fromDay),
  ).toEqual(shape.partialFromDays);
  // Every bucket of the expectation is a bucket of the window.
  for (const want of expected.trend) {
    expect(buckets).toContainEqual(
      expect.objectContaining({ fromDay: want.fromDay, toDay: want.toDay }),
    );
  }
  for (const bucket of buckets) {
    const want = expected.trend.find((item) => item.fromDay === bucket.fromDay);
    const sampleSize = want?.sampleSize ?? 0;
    expect(bucket.sampleSize, bucket.from).toBe(sampleSize);
    expect(bucket.lowSample, bucket.from).toBe(!isCount && sampleSize < 5);
    if (want === undefined) {
      expect(bucket.value, bucket.from).toBe(isCount ? 0 : null);
    } else {
      expect(bucket.value, bucket.from).toBeCloseTo(want.value, 10);
    }
  }
}

/** The completion time of the last successful collection run of a dataset. */
export function asOfOf(data: GoldenDataset): Date {
  const finishedAt = data.collectionRuns.at(-1)?.finishedAt;
  if (finishedAt === null || finishedAt === undefined) {
    throw new Error('the dataset has no finished collection run');
  }
  return finishedAt;
}

/**
 * Returns the day offset of a bucket date from the load day of `asOf`.
 *
 * @param asOf - The completion time of the last successful collection run.
 * @returns A function from an ISO date to its day offset; 0 is the load day.
 */
export function dayOffsetFrom(asOf: Date): (date: string) => number {
  const loadDay = startOfUtcDay(asOf).getTime();
  return (date) => Math.round((Date.parse(date) - loadDay) / DAY_MS);
}
