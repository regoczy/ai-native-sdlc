import type { TrendBucket } from '@ai-native-sdlc/contracts';
import { CHART_WIDTH, layoutTrend } from './trend-layout';

/** A daily bucket with a value of 2 and a sample of 5. */
const bucketOf = (fields: Partial<TrendBucket> = {}): TrendBucket => ({
  from: '2026-12-01',
  to: '2026-12-01',
  value: 2,
  sampleSize: 5,
  lowSample: false,
  partial: false,
  ...fields,
});

describe('layoutTrend', () => {
  it('centres each bucket in an equal share of the width, oldest on the left', () => {
    const { points } = layoutTrend([
      bucketOf({ value: 1 }),
      bucketOf({ value: 2 }),
      bucketOf({ value: 3 }),
    ]);
    expect(points.map((point) => point?.x)).toEqual([
      CHART_WIDTH / 6,
      CHART_WIDTH / 2,
      (CHART_WIDTH * 5) / 6,
    ]);
  });

  it('scales the values from the zero line to the largest value', () => {
    const { points, baseline } = layoutTrend([
      bucketOf({ value: 0 }),
      bucketOf({ value: 5 }),
      bucketOf({ value: 10 }),
    ]);
    const [zero, half, top] = points.map((point) => point?.y ?? NaN);
    expect(zero).toBe(baseline);
    expect(top).toBeLessThan(half);
    expect(baseline - half).toBeCloseTo((baseline - top) / 2);
  });

  it('draws all values on the zero line when every value is zero', () => {
    const { points, baseline } = layoutTrend([
      bucketOf({ value: 0 }),
      bucketOf({ value: 0 }),
    ]);
    expect(points.map((point) => point?.y)).toEqual([baseline, baseline]);
  });

  it('leaves an empty bucket as a gap: no point and no line over it', () => {
    const { points, segments } = layoutTrend([
      bucketOf({ value: 1 }),
      bucketOf({ value: null, sampleSize: 0, lowSample: true }),
      bucketOf({ value: 3 }),
      bucketOf({ value: 4 }),
    ]);
    expect(points[1]).toBeNull();
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ x1: points[2]?.x, x2: points[3]?.x });
  });

  it('marks a low-sample point and every line that touches it', () => {
    const { points, segments } = layoutTrend([
      bucketOf(),
      bucketOf({ sampleSize: 2, lowSample: true }),
      bucketOf(),
      bucketOf(),
    ]);
    expect(points.map((point) => point?.lowSample)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(segments.map((segment) => segment.lowSample)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('puts a band behind every partial bucket', () => {
    const { partialBands } = layoutTrend([
      bucketOf({ partial: true }),
      bucketOf(),
      bucketOf(),
      bucketOf({ partial: true }),
    ]);
    expect(partialBands).toEqual([
      { x: 0, width: CHART_WIDTH / 4 },
      { x: (CHART_WIDTH * 3) / 4, width: CHART_WIDTH / 4 },
    ]);
  });

  it('lays out 30 daily buckets', () => {
    const buckets = Array.from({ length: 30 }, () => bucketOf());
    const { points, segments } = layoutTrend(buckets);
    expect(points).toHaveLength(30);
    expect(segments).toHaveLength(29);
  });

  it('draws nothing when every bucket is empty', () => {
    const { points, segments } = layoutTrend([
      bucketOf({ value: null, sampleSize: 0 }),
      bucketOf({ value: null, sampleSize: 0 }),
    ]);
    expect(points).toEqual([null, null]);
    expect(segments).toEqual([]);
  });
});
