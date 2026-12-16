import { expect, test, type Locator } from '@playwright/test';
import {
  dashboardResponseSchema,
  type WindowDays,
} from '@ai-native-sdlc/contracts';
import {
  EXPECTED_DELIVERY,
  EXPECTED_TREND_BUCKETS,
  type ExpectedMetric,
} from '../../../tools/seed/golden/expected-delivery';
import {
  countOf,
  DELIVERY_GROUPS,
  deliveryGroup,
  metricCard,
  type MetricOnPage,
} from './support/delivery-page';

/** The minimum sample size of a trend bucket that is not de-emphasized. */
const MIN_SAMPLE_SIZE = 5;

/** One day in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The format of the page for the day of a trend bucket. */
const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** One trend bucket of a window, by its first and last day as offsets. */
interface BucketDays {
  readonly fromDay: number;
  readonly toDay: number;
}

/**
 * Lists every trend bucket of a window, oldest first, the empty ones included.
 *
 * @remarks
 * The 7- and 30-day windows have one bucket per day, up to day 0. The 90-day
 * window has weekly buckets counted back from day 0; the oldest bucket starts
 * on day -89, the first day of the window (tools/seed/golden/README.md).
 *
 * @param window - The window in days.
 * @returns The first and last day of every bucket.
 */
function bucketsOf(window: WindowDays): BucketDays[] {
  const { count } = EXPECTED_TREND_BUCKETS[window];
  const length = window === 90 ? 7 : 1;
  return Array.from({ length: count }, (_, index) => {
    const toDay = -(count - 1 - index) * length;
    return { fromDay: Math.max(toDay - length + 1, 1 - window), toDay };
  });
}

/**
 * Builds the cells of the trend table of one metric, row by row.
 *
 * @remarks
 * A row has the period, the value, the sample size, and the notes. An empty
 * bucket shows "no data", except for deployment frequency, whose bucket
 * counts deployments and is 0. A bucket with a value below the minimum sample
 * size is a low sample, except for deployment frequency; a partial bucket is
 * a partial period (contracts/dashboard-api.md "Trend").
 *
 * @param metric - How the page shows the metric.
 * @param expected - The hand-calculated values of the metric in the window.
 * @param window - The window in days.
 * @param loadDay - UTC midnight of the load day, in milliseconds.
 * @returns The texts of the cells, in reading order.
 */
function trendCells(
  metric: MetricOnPage,
  expected: ExpectedMetric,
  window: WindowDays,
  loadDay: number,
): string[] {
  const { partialFromDays } = EXPECTED_TREND_BUCKETS[window];
  const dayOf = (offset: number): string =>
    dayFormat.format(new Date(loadDay + offset * DAY_MS));
  const counted = metric.key === 'deploymentFrequency';

  return bucketsOf(window).flatMap(({ fromDay, toDay }) => {
    const bucket = expected.trend.find((item) => item.fromDay === fromDay);
    const sampleSize = bucket?.sampleSize ?? 0;
    const value = bucket?.value ?? (counted ? 0 : null);
    const notes: string[] = [];
    if (value !== null && !counted && sampleSize < MIN_SAMPLE_SIZE) {
      notes.push('low sample');
    }
    if (partialFromDays.includes(fromDay)) {
      notes.push('partial period');
    }
    return [
      fromDay === toDay
        ? dayOf(fromDay)
        : `${dayOf(fromDay)} – ${dayOf(toDay)}`,
      value === null ? 'no data' : metric.formatBucket(value),
      String(sampleSize),
      notes.join(', '),
    ];
  });
}

/**
 * Checks the headline of one metric card against the expected values.
 *
 * @param card - The card of the metric.
 * @param metric - How the page shows the metric.
 * @param expected - The hand-calculated values of the metric in the window.
 */
async function expectHeadline(
  card: Locator,
  metric: MetricOnPage,
  expected: ExpectedMetric,
): Promise<void> {
  const { status, value, sampleSize } = expected;
  if (status === 'ok' && value !== null) {
    await expect(card.locator('.metric-card__value')).toHaveText(
      metric.format(value),
    );
  } else {
    expect(status, metric.name).toBe('insufficient_data');
    await expect(card.locator('.metric-card__status')).toHaveText(
      'insufficient data',
    );
    await expect(card.locator('.metric-card__value')).toHaveCount(0);
  }
  await expect(card.locator('.metric-card__sample')).toHaveText(
    `Sample size: ${countOf(sampleSize, metric.sampleOf)}`,
  );
}

test('001/US1-AS2 updates all metrics and trends for the selected window', async ({
  page,
}) => {
  // The trend periods are dates: day 0 is the UTC day of `asOf`, the end of
  // the loaded dataset (tools/seed/golden/README.md "Anchoring").
  const firstResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('/api/v1/dashboard'),
  );
  await page.goto('/');
  const { meta } = dashboardResponseSchema.parse(
    await (await firstResponse).json(),
  );
  if (meta.asOf === null) {
    throw new Error('The golden dataset has no successful collection run.');
  }
  const asOf = new Date(meta.asOf);
  const loadDay = Date.UTC(
    asOf.getUTCFullYear(),
    asOf.getUTCMonth(),
    asOf.getUTCDate(),
  );

  for (const window of [7, 90] as const) {
    await page.getByRole('radio', { name: `${window} days` }).check();
    await expect(page).toHaveURL(new RegExp(`[?&]window=${window}(&|$)`));
    await expect(
      page.getByRole('radio', { name: `${window} days` }),
    ).toBeChecked();

    for (const group of DELIVERY_GROUPS) {
      const region = deliveryGroup(page, group.title);
      for (const metric of group.metrics) {
        const expected = EXPECTED_DELIVERY[window][metric.key];
        const card = metricCard(page, region, metric.name);
        await test.step(`${window} days: ${metric.name}`, async () => {
          await expectHeadline(card, metric, expected);
          await expect(
            card.locator('.trend-chart__table tbody tr > *'),
          ).toHaveText(trendCells(metric, expected, window, loadDay));
        });
      }
    }
  }
});
