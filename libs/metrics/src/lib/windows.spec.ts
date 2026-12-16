import { metricSchema, type TrendBucket } from '@ai-native-sdlc/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  countBucket,
  headline,
  isInWindow,
  itemsByBucket,
  trendBucket,
  windowEndingAt,
  type BucketSpan,
} from './windows';

const asOf = new Date('2026-12-29T14:03:11Z');

/** Checks a trend against the rules of the dashboard response. */
function parseTrend(trend: TrendBucket[]) {
  return metricSchema.safeParse({
    status: 'no_data',
    value: null,
    unit: 'hours',
    sampleSize: 0,
    sampleOf: 'changes',
    attribution: 'deployment_time',
    trend,
  });
}

/** The buckets of a window as trend buckets without items. */
function emptyTrend(buckets: readonly BucketSpan[]): TrendBucket[] {
  return buckets.map((span) => trendBucket(span, 0, () => 0));
}

describe('windowEndingAt (FR-002, research.md R4)', () => {
  it('covers the 7 UTC days that end with the day of asOf, in daily buckets', () => {
    const window = windowEndingAt(asOf, 7);

    expect(window.days).toBe(7);
    expect(window.from).toEqual(new Date('2026-12-23T00:00:00Z'));
    expect(window.to).toEqual(asOf);
    expect(window.bucket).toBe('day');
    expect(window.buckets.map((bucket) => bucket.from)).toEqual([
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
    ]);
    expect(window.buckets.every((bucket) => bucket.from === bucket.to)).toBe(
      true,
    );
  });

  it('covers 30 days in daily buckets, and marks only the day of asOf as partial', () => {
    const window = windowEndingAt(asOf, 30);

    expect(window.from).toEqual(new Date('2026-11-30T00:00:00Z'));
    expect(window.bucket).toBe('day');
    expect(window.buckets).toHaveLength(30);
    expect(window.buckets[0]).toEqual({
      from: '2026-11-30',
      to: '2026-11-30',
      partial: false,
    });
    expect(window.buckets[29]).toEqual({
      from: '2026-12-29',
      to: '2026-12-29',
      partial: true,
    });
    expect(window.buckets.filter((bucket) => bucket.partial)).toHaveLength(1);
  });

  it('covers 90 days in 13 weekly buckets counted back from the day of asOf', () => {
    const window = windowEndingAt(asOf, 90);

    expect(window.from).toEqual(new Date('2026-10-01T00:00:00Z'));
    expect(window.bucket).toBe('week');
    expect(window.buckets).toHaveLength(13);
    // The oldest bucket covers the 6 days that are left: partial.
    expect(window.buckets[0]).toEqual({
      from: '2026-10-01',
      to: '2026-10-06',
      partial: true,
    });
    expect(window.buckets[1]).toEqual({
      from: '2026-10-07',
      to: '2026-10-13',
      partial: false,
    });
    // The newest bucket contains asOf: partial.
    expect(window.buckets[12]).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      partial: true,
    });
    expect(window.buckets.slice(1, 12).every((bucket) => !bucket.partial)).toBe(
      true,
    );
  });

  it.each([7, 30, 90] as const)(
    'gives %i-day buckets that the dashboard response accepts',
    (days) => {
      const window = windowEndingAt(asOf, days);

      expect(parseTrend(emptyTrend(window.buckets)).success).toBe(true);
    },
  );

  it('counts the day of asOf as the last day when asOf is at midnight', () => {
    const window = windowEndingAt(new Date('2026-12-29T00:00:00Z'), 7);

    expect(window.from).toEqual(new Date('2026-12-23T00:00:00Z'));
    expect(window.buckets[6]).toEqual({
      from: '2026-12-29',
      to: '2026-12-29',
      partial: true,
    });
  });

  it('crosses the end of a year and a leap day in UTC days', () => {
    const window = windowEndingAt(new Date('2028-03-01T23:59:59Z'), 7);

    expect(window.from).toEqual(new Date('2028-02-24T00:00:00Z'));
    expect(window.buckets.map((bucket) => bucket.from)).toContain('2028-02-29');
    expect(windowEndingAt(new Date('2027-01-02T08:00:00Z'), 7).from).toEqual(
      new Date('2026-12-27T00:00:00Z'),
    );
  });

  it('does not share the asOf it was given', () => {
    const end = new Date(asOf.getTime());
    const window = windowEndingAt(end, 7);
    end.setUTCFullYear(2000);

    expect(window.to).toEqual(asOf);
  });
});

describe('isInWindow', () => {
  const window = windowEndingAt(asOf, 7);

  it('includes the start of the first day and asOf', () => {
    expect(isInWindow(window, new Date('2026-12-23T00:00:00Z'))).toBe(true);
    expect(isInWindow(window, asOf)).toBe(true);
  });

  it('leaves out the day before the window and the time after asOf', () => {
    expect(isInWindow(window, new Date('2026-12-22T23:59:59.999Z'))).toBe(
      false,
    );
    expect(isInWindow(window, new Date(asOf.getTime() + 1))).toBe(false);
  });
});

describe('itemsByBucket', () => {
  type Item = { id: string; at: Date };
  const item = (id: string, at: string): Item => ({ id, at: new Date(at) });
  const timeOf = (entry: Item) => entry.at;
  const ids = (buckets: Item[][]) =>
    buckets.map((bucket) => bucket.map((entry) => entry.id));

  it('puts each item into the day bucket of its UTC day', () => {
    const window = windowEndingAt(asOf, 7);
    const buckets = itemsByBucket(
      window,
      [
        item('a', '2026-12-23T00:00:00Z'),
        item('b', '2026-12-25T23:59:59Z'),
        item('c', '2026-12-25T00:00:01Z'),
        item('d', '2026-12-29T14:03:11Z'),
      ],
      timeOf,
    );

    expect(ids(buckets)).toEqual([['a'], [], ['b', 'c'], [], [], [], ['d']]);
  });

  it('puts each item into the week bucket that contains its day', () => {
    const window = windowEndingAt(asOf, 90);
    const buckets = itemsByBucket(
      window,
      [
        item('first-day', '2026-10-01T00:00:00Z'),
        item('end-of-oldest', '2026-10-06T23:59:59Z'),
        item('start-of-second', '2026-10-07T00:00:00Z'),
        item('newest', '2026-12-23T00:00:00Z'),
      ],
      timeOf,
    );

    expect(buckets).toHaveLength(13);
    expect(ids(buckets)[0]).toEqual(['first-day', 'end-of-oldest']);
    expect(ids(buckets)[1]).toEqual(['start-of-second']);
    expect(ids(buckets)[12]).toEqual(['newest']);
  });

  it('leaves out the items outside the window', () => {
    const window = windowEndingAt(asOf, 7);
    const buckets = itemsByBucket(
      window,
      [
        item('before', '2026-12-22T23:59:59Z'),
        item('after', '2026-12-29T14:03:12Z'),
      ],
      timeOf,
    );

    expect(buckets.flat()).toEqual([]);
  });
});

describe('headline (FR-005)', () => {
  it('gives no_data and no value for a sample of 0', () => {
    const value = vi.fn(() => 1);

    expect(headline(0, value)).toEqual({ status: 'no_data', value: null });
    expect(value).not.toHaveBeenCalled();
  });

  it.each([1, 4])(
    'gives insufficient_data and no value for a sample of %i',
    (sampleSize) => {
      const value = vi.fn(() => 1);

      expect(headline(sampleSize, value)).toEqual({
        status: 'insufficient_data',
        value: null,
      });
      expect(value).not.toHaveBeenCalled();
    },
  );

  it('gives ok and the value from a sample of 5', () => {
    expect(headline(5, () => 12.5)).toEqual({ status: 'ok', value: 12.5 });
  });
});

describe('trendBucket (FR-003)', () => {
  const span: BucketSpan = {
    from: '2026-12-23',
    to: '2026-12-29',
    partial: true,
  };

  it('is a gap without a value when the bucket has no items', () => {
    const value = vi.fn(() => 1);

    expect(trendBucket(span, 0, value)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: null,
      sampleSize: 0,
      lowSample: true,
      partial: true,
    });
    expect(value).not.toHaveBeenCalled();
  });

  it.each([1, 4])(
    'keeps the value of a sample of %i and marks it lowSample',
    (sampleSize) => {
      expect(trendBucket(span, sampleSize, () => 3)).toMatchObject({
        value: 3,
        sampleSize,
        lowSample: true,
      });
    },
  );

  it('does not mark a sample of 5 as lowSample', () => {
    expect(trendBucket(span, 5, () => 3)).toMatchObject({
      value: 3,
      sampleSize: 5,
      lowSample: false,
    });
  });

  it('keeps the partial flag of its bucket', () => {
    expect(trendBucket({ ...span, partial: false }, 5, () => 3).partial).toBe(
      false,
    );
  });
});

describe('countBucket (FR-003)', () => {
  const span: BucketSpan = {
    from: '2026-12-29',
    to: '2026-12-29',
    partial: true,
  };

  it.each([0, 2, 5])(
    'gives the count %i as the value and is never lowSample',
    (count) => {
      expect(countBucket(span, count)).toEqual({
        from: '2026-12-29',
        to: '2026-12-29',
        value: count,
        sampleSize: count,
        lowSample: false,
        partial: true,
      });
    },
  );
});
