import type { Delivery, Metric, WindowDays } from '@ai-native-sdlc/contracts';
import { computeDashboard } from '@ai-native-sdlc/metrics';
import { describe, expect, it } from 'vitest';
import { buildBaseDataset, startOfUtcDay, type GoldenDataset } from './base';
import { EXPECTED_DELIVERY, type ExpectedMetric } from './expected-delivery';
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
 * headline, and every trend bucket, the empty ones included.
 *
 * @param actual - The metric as `libs/metrics` calculates it.
 * @param expected - The hand-calculated values.
 * @param emptyValue - The value of a bucket without items.
 * @param dayOffset - The day offset of a bucket date from the load day.
 */
function expectMetric(
  actual: Metric,
  expected: ExpectedMetric,
  emptyValue: number | null,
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
  // Every bucket of the expectation is a bucket of the window.
  for (const want of expected.trend) {
    expect(buckets).toContainEqual(
      expect.objectContaining({ fromDay: want.fromDay, toDay: want.toDay }),
    );
  }
  for (const bucket of buckets) {
    const want = expected.trend.find((item) => item.fromDay === bucket.fromDay);
    expect(bucket.sampleSize, bucket.from).toBe(want?.sampleSize ?? 0);
    if (want === undefined) {
      expect(bucket.value, bucket.from).toBe(emptyValue);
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
        name === 'deploymentFrequency' ? 0 : null,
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
