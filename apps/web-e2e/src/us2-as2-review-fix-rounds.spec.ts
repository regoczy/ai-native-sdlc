import { expect, test } from '@playwright/test';
import {
  dashboardResponseSchema,
  MIN_SAMPLE_SIZE,
} from '@ai-native-sdlc/contracts';
import { EXPECTED_AI_WORKFLOW } from '../../../tools/seed/golden/expected-ai-workflow';
import { EXPECTED_TREND_BUCKETS } from '../../../tools/seed/golden/expected-delivery';
import { countOf, metricCard } from './support/delivery-page';

/** One day in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The number format of the page for values per change. */
const oneDecimal = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

/** Shows a value per change with at most one decimal, for example `1.4 per change`. */
const perChange = (value: number): string =>
  `${oneDecimal.format(value)} per change`;

/** The format of the page for the day of a trend bucket. */
const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

test('001/US2-AS2 shows the average and maximum review-fix rounds with a trend', async ({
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

  // FR-002: the default window is 30 days.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  const { status, value, sampleSize, max, trend } =
    EXPECTED_AI_WORKFLOW[30].reviewFixRounds;
  // Review–fix rounds of `base` have a value and a maximum in 30 days, and
  // changes with more than one round; a change of the dataset that breaks
  // this needs a change of this test.
  expect(status).toBe('ok');
  if (value === null || max === null) {
    throw new Error('Review–fix rounds have no expected value in 30 days.');
  }
  expect(max).toBeGreaterThan(1);

  const section = page.getByRole('region', {
    name: 'AI workflow',
    exact: true,
  });
  const card = metricCard(page, section, 'Review–fix rounds');

  // FR-010: the average number of rounds per reviewed change.
  await expect(card.locator('.metric-card__value')).toHaveText(
    perChange(value),
  );
  await expect(card.locator('.metric-card__sample')).toHaveText(
    `Sample size: ${countOf(sampleSize, ['change', 'changes'])}`,
  );

  // FR-010: the maximum number of rounds of one reviewed change.
  const details = card.locator('.metric-card__detail');
  await expect(details.locator('dt')).toHaveText(['Maximum rounds']);
  await expect(details.locator('dd')).toHaveText([String(max)]);

  // FR-010, FR-003: the trend has one bucket per day of the window, oldest
  // first. An empty bucket has no value; a bucket below the minimum sample
  // size is a low sample, and the bucket of day 0 is a partial period.
  const { count, partialFromDays } = EXPECTED_TREND_BUCKETS[30];
  const buckets = Array.from({ length: count }, (_, index) => {
    const offset = index - (count - 1);
    const bucket = trend.find((item) => item.fromDay === offset);
    return {
      offset,
      value: bucket?.value ?? null,
      sampleSize: bucket?.sampleSize ?? 0,
      partial: partialFromDays.includes(offset),
    };
  });
  await expect(card.locator('.trend-chart__table tbody tr > *')).toHaveText(
    buckets.flatMap((bucket) => {
      const notes: string[] = [];
      if (bucket.value !== null && bucket.sampleSize < MIN_SAMPLE_SIZE) {
        notes.push('low sample');
      }
      if (bucket.partial) {
        notes.push('partial period');
      }
      return [
        dayFormat.format(new Date(loadDay + bucket.offset * DAY_MS)),
        bucket.value === null ? 'no data' : perChange(bucket.value),
        String(bucket.sampleSize),
        notes.join(', '),
      ];
    }),
  );

  // The chart draws a point for every bucket with a value, and no point for
  // an empty bucket.
  await expect(
    card.locator('svg.trend-chart__plot .trend-chart__point'),
  ).toHaveCount(buckets.filter((bucket) => bucket.value !== null).length);
});
