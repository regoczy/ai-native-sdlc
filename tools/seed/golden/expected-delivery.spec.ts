import type { Delivery, Metric, WindowDays } from '@ai-native-sdlc/contracts';
import { computeDashboard } from '@ai-native-sdlc/metrics';
import { describe, expect, it } from 'vitest';
import { buildBaseDataset, startOfUtcDay, type GoldenDataset } from './base';
import {
  EXPECTED_DELIVERY,
  EXPECTED_TREND_BUCKETS,
  type ExpectedMetric,
  type ExpectedTrendBuckets,
} from './expected-delivery';
import { buildMixedDataset, buildStaleDataset } from './variants';

const DAY_MS = 24 * 60 * 60 * 1000;
const LOAD_TIME = new Date('2026-12-14T09:30:00.000Z');
const WINDOWS: readonly WindowDays[] = [7, 30, 90];
const METRICS: readonly (keyof Delivery)[] = [
  'changeLeadTime',
  'deploymentFrequency',
  'failedDeploymentRecoveryTime',
  'changeFailRate',
  'deploymentReworkRate',
];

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
function expectMetric(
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

/**
 * Checks every delivery metric of a dataset in every window.
 *
 * @param data - The dataset.
 * @param asOf - The completion time of its last successful collection run.
 */
function expectDelivery(data: GoldenDataset, asOf: Date): void {
  const loadDay = startOfUtcDay(asOf).getTime();
  const dayOffset = (date: string): number =>
    Math.round((Date.parse(date) - loadDay) / DAY_MS);
  for (const days of WINDOWS) {
    const { delivery } = computeDashboard(data, asOf, days);
    for (const name of METRICS) {
      expectMetric(
        delivery[name],
        EXPECTED_DELIVERY[days][name],
        EXPECTED_TREND_BUCKETS[days],
        name === 'deploymentFrequency',
        dayOffset,
      );
    }
  }
}

/** The completion time of the last successful collection run of a dataset. */
function asOfOf(data: GoldenDataset): Date {
  const finishedAt = data.collectionRuns.at(-1)?.finishedAt;
  if (finishedAt === null || finishedAt === undefined) {
    throw new Error('the dataset has no finished collection run');
  }
  return finishedAt;
}

describe('EXPECTED_DELIVERY (SC-002)', () => {
  it.each([
    '2026-12-14T00:01:00.000Z',
    LOAD_TIME.toISOString(),
    '2026-12-14T23:59:00.000Z',
  ])(
    'equals what libs/metrics calculates from base loaded at %s',
    (loadTime) => {
      const data = buildBaseDataset(new Date(loadTime));
      expectDelivery(data, asOfOf(data));
    },
  );

  it('equals what libs/metrics calculates from the variant mixed', () => {
    const data = buildMixedDataset(LOAD_TIME);
    expectDelivery(data, asOfOf(data));
  });

  it('equals what libs/metrics calculates from the variant stale at its own asOf', () => {
    const data = buildStaleDataset(LOAD_TIME);
    expectDelivery(data, asOfOf(data));
  });
});
