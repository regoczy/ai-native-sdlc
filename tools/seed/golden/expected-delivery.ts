import type {
  Delivery,
  MetricStatus,
  WindowDays,
} from '@ai-native-sdlc/contracts';

/**
 * A trend bucket that has items, with its first and last day as offsets from
 * the load day (0 is the load day, -1 the day before).
 */
export interface ExpectedTrendBucket {
  /** The first day of the bucket. */
  readonly fromDay: number;
  /** The last day of the bucket; equal to `fromDay` for a daily bucket. */
  readonly toDay: number;
  /** The value of the bucket; for deployment frequency, the number of deployments. */
  readonly value: number;
  /** The number of items in the bucket. */
  readonly sampleSize: number;
}

/**
 * The hand-calculated headline and trend of one metric in one window.
 *
 * @remarks
 * `trend` lists only the buckets that have items, oldest first. Every other
 * bucket of the window has no items: its value is `null`, or 0 for
 * deployment frequency, whose bucket value is a count.
 */
export interface ExpectedMetric {
  readonly status: MetricStatus;
  /** The headline value; `null` unless the status is `ok`. */
  readonly value: number | null;
  readonly sampleSize: number;
  readonly trend: readonly ExpectedTrendBucket[];
}

/** The hand-calculated values of the five delivery metrics in one window. */
export type ExpectedDelivery = Readonly<Record<keyof Delivery, ExpectedMetric>>;

/** A daily trend bucket of the day `offset`. */
export const day = (
  offset: number,
  value: number,
  sampleSize: number,
): ExpectedTrendBucket => ({
  fromDay: offset,
  toDay: offset,
  value,
  sampleSize,
});

/**
 * A weekly trend bucket of the 90-day window that ends on day `toDay`.
 *
 * @remarks
 * The weekly buckets are counted back from day 0, so a bucket covers the six
 * days before `toDay` and `toDay` itself. The oldest bucket, -89 to -84,
 * covers six days, because the window starts on day -89.
 */
export const week = (
  toDay: number,
  value: number,
  sampleSize: number,
): ExpectedTrendBucket => ({
  fromDay: Math.max(toDay - 6, -89),
  toDay,
  value,
  sampleSize,
});

/**
 * The delivery values of the golden dataset `base`, calculated by hand, per
 * window (SC-002).
 *
 * @remarks
 * `README.md`, "Expected delivery values", shows the working. The values were
 * not produced by running `libs/metrics`; `expected-delivery.spec.ts` checks
 * that the library gives the same. A ratio is written as the fraction it was
 * counted as, and a time in hours as the median of the hand-calculated lead or
 * recovery times. The variants `mixed` and `stale` have the same delivery
 * values: `mixed` changes no bot and no deployment, and `stale` moves every
 * fact together with `asOf`.
 */
export const EXPECTED_DELIVERY: Readonly<Record<WindowDays, ExpectedDelivery>> =
  {
    7: {
      changeLeadTime: {
        status: 'ok',
        value: 34.5,
        sampleSize: 8,
        trend: [
          day(-6, 97, 3),
          day(-5, 5, 1),
          day(-3, 36, 2),
          day(-2, 24, 1),
          day(-1, 25, 1),
        ],
      },
      deploymentFrequency: {
        status: 'ok',
        value: 5,
        sampleSize: 5,
        trend: [
          day(-6, 1, 1),
          day(-5, 1, 1),
          day(-3, 1, 1),
          day(-2, 1, 1),
          day(-1, 1, 1),
        ],
      },
      failedDeploymentRecoveryTime: {
        status: 'insufficient_data',
        value: null,
        sampleSize: 1,
        trend: [day(-6, 28, 1)],
      },
      changeFailRate: {
        status: 'ok',
        value: 2 / 5,
        sampleSize: 5,
        trend: [
          day(-6, 1, 1),
          day(-5, 0, 1),
          day(-3, 1, 1),
          day(-2, 0, 1),
          day(-1, 0, 1),
        ],
      },
      deploymentReworkRate: {
        status: 'ok',
        value: 1 / 5,
        sampleSize: 5,
        trend: [
          day(-6, 0, 1),
          day(-5, 1, 1),
          day(-3, 0, 1),
          day(-2, 0, 1),
          day(-1, 0, 1),
        ],
      },
    },
    30: {
      changeLeadTime: {
        status: 'ok',
        value: 34.5,
        sampleSize: 18,
        trend: [
          day(-28, 47, 2),
          day(-27, 5, 1),
          day(-24, 49, 1),
          day(-20, 61.5, 2),
          day(-19, 4, 1),
          day(-18, 4, 1),
          day(-15, 49, 1),
          day(-12, 73, 1),
          day(-6, 97, 3),
          day(-5, 5, 1),
          day(-3, 36, 2),
          day(-2, 24, 1),
          day(-1, 25, 1),
        ],
      },
      deploymentFrequency: {
        status: 'ok',
        value: (14 * 7) / 30,
        sampleSize: 14,
        trend: [
          day(-28, 1, 1),
          day(-27, 1, 1),
          day(-24, 1, 1),
          day(-20, 1, 1),
          day(-19, 1, 1),
          day(-18, 1, 1),
          day(-15, 1, 1),
          day(-12, 1, 1),
          day(-10, 1, 1),
          day(-6, 1, 1),
          day(-5, 1, 1),
          day(-3, 1, 1),
          day(-2, 1, 1),
          day(-1, 1, 1),
        ],
      },
      failedDeploymentRecoveryTime: {
        status: 'ok',
        value: 28,
        sampleSize: 5,
        trend: [
          day(-28, 32.5, 2),
          day(-20, 29, 1),
          day(-19, 16, 1),
          day(-6, 28, 1),
        ],
      },
      changeFailRate: {
        status: 'ok',
        value: 5 / 14,
        sampleSize: 14,
        trend: [
          day(-28, 1, 1),
          day(-27, 0, 1),
          day(-24, 0, 1),
          day(-20, 1, 1),
          day(-19, 1, 1),
          day(-18, 0, 1),
          day(-15, 0, 1),
          day(-12, 0, 1),
          day(-10, 0, 1),
          day(-6, 1, 1),
          day(-5, 0, 1),
          day(-3, 1, 1),
          day(-2, 0, 1),
          day(-1, 0, 1),
        ],
      },
      deploymentReworkRate: {
        status: 'ok',
        value: 4 / 11,
        sampleSize: 11,
        trend: [
          day(-28, 0, 1),
          day(-27, 1, 1),
          day(-20, 0, 1),
          day(-19, 1, 1),
          day(-18, 1, 1),
          day(-10, 0, 1),
          day(-6, 0, 1),
          day(-5, 1, 1),
          day(-3, 0, 1),
          day(-2, 0, 1),
          day(-1, 0, 1),
        ],
      },
    },
    90: {
      changeLeadTime: {
        status: 'ok',
        value: 49,
        sampleSize: 28,
        trend: [
          week(-84, 70.5, 2),
          week(-70, 120, 1),
          week(-56, 40.5, 2),
          week(-49, 96, 1),
          week(-35, 37.5, 2),
          week(-28, 58.5, 4),
          week(-21, 27, 2),
          week(-14, 25, 5),
          week(-7, 73, 1),
          week(0, 34.5, 8),
        ],
      },
      deploymentFrequency: {
        status: 'ok',
        value: (22 * 7) / 90,
        sampleSize: 22,
        trend: [
          week(-84, 1, 1),
          week(-70, 1, 1),
          week(-56, 2, 2),
          week(-49, 1, 1),
          week(-35, 2, 2),
          week(-28, 2, 2),
          week(-21, 2, 2),
          week(-14, 4, 4),
          week(-7, 2, 2),
          week(0, 5, 5),
        ],
      },
      failedDeploymentRecoveryTime: {
        status: 'ok',
        value: 26,
        sampleSize: 7,
        trend: [
          week(-56, 26, 1),
          week(-35, 19, 1),
          week(-28, 32.5, 2),
          week(-14, 22.5, 2),
          week(0, 28, 1),
        ],
      },
      changeFailRate: {
        status: 'ok',
        value: 7 / 22,
        sampleSize: 22,
        trend: [
          week(-84, 0, 1),
          week(-70, 0, 1),
          week(-56, 1 / 2, 2),
          week(-49, 0, 1),
          week(-35, 1 / 2, 2),
          week(-28, 1 / 2, 2),
          week(-21, 0, 2),
          week(-14, 2 / 4, 4),
          week(-7, 0, 2),
          week(0, 2 / 5, 5),
        ],
      },
      deploymentReworkRate: {
        status: 'ok',
        value: 6 / 19,
        sampleSize: 19,
        trend: [
          week(-84, 0, 1),
          week(-70, 0, 1),
          week(-56, 1 / 2, 2),
          week(-49, 0, 1),
          week(-35, 1 / 2, 2),
          week(-28, 0, 2),
          week(-21, 1, 1),
          week(-14, 2 / 3, 3),
          week(-7, 0, 1),
          week(0, 1 / 5, 5),
        ],
      },
    },
  };

/** The trend buckets of a window: how many there are, and which are partial. */
export interface ExpectedTrendBuckets {
  /** The number of buckets, the empty ones included. */
  readonly count: number;
  /** The first days of the `partial` buckets, oldest first. */
  readonly partialFromDays: readonly number[];
}

/**
 * The trend buckets of each window (contracts/dashboard-api.md "Trend").
 *
 * @remarks
 * The 7- and 30-day windows have one bucket per day; only the last, day 0,
 * is partial, because it contains `asOf`. The 90-day window has 13 weekly
 * buckets counted back from day 0: the oldest, -89 to -84, is partial because
 * it covers six days, and the last, -6 to 0, because it contains `asOf`.
 * `lowSample` is not listed per bucket: it is true when a bucket has fewer
 * than 5 items, the empty buckets included, and always false for deployment
 * frequency, so it follows from the sample sizes above.
 */
export const EXPECTED_TREND_BUCKETS: Readonly<
  Record<WindowDays, ExpectedTrendBuckets>
> = {
  7: { count: 7, partialFromDays: [0] },
  30: { count: 30, partialFromDays: [0] },
  90: { count: 13, partialFromDays: [-89, -6] },
};
