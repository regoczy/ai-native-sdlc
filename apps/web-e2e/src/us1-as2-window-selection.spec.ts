import { expect, test, type Locator } from '@playwright/test';
import {
  dashboardResponseSchema,
  MIN_SAMPLE_SIZE,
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

/** One day in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The format of the page for the day of a trend bucket. */
const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** One trend bucket of a window, as the page shows it. */
interface BucketOnPage {
  /** The first day of the bucket, as an offset from the load day. */
  readonly fromDay: number;
  /** The last day of the bucket; equal to `fromDay` for a daily bucket. */
  readonly toDay: number;
  /** The value of the bucket; `null` for an empty bucket. */
  readonly value: number | null;
  readonly sampleSize: number;
  /** Whether the bucket has a value and is drawn de-emphasized. */
  readonly lowSample: boolean;
  readonly partial: boolean;
}

/**
 * Lists every trend bucket of one metric in a window, oldest first, the empty
 * ones included.
 *
 * @remarks
 * The 7- and 30-day windows have one bucket per day, up to day 0. The 90-day
 * window has weekly buckets counted back from day 0; the oldest bucket starts
 * on day -89, the first day of the window (tools/seed/golden/README.md). An
 * empty bucket has no value, except for deployment frequency, whose bucket
 * counts deployments and is 0. A bucket with a value below the minimum sample
 * size is a low sample, except for deployment frequency
 * (contracts/dashboard-api.md "Trend").
 *
 * @param metric - How the page shows the metric.
 * @param expected - The hand-calculated values of the metric in the window.
 * @param window - The window in days.
 * @returns The buckets of the trend.
 */
function bucketsOf(
  metric: MetricOnPage,
  expected: ExpectedMetric,
  window: WindowDays,
): BucketOnPage[] {
  const { count, partialFromDays } = EXPECTED_TREND_BUCKETS[window];
  const length = window === 90 ? 7 : 1;
  const counted = metric.key === 'deploymentFrequency';
  return Array.from({ length: count }, (_, index) => {
    const toDay = -(count - 1 - index) * length;
    const fromDay = Math.max(toDay - length + 1, 1 - window);
    const bucket = expected.trend.find((item) => item.fromDay === fromDay);
    const sampleSize = bucket?.sampleSize ?? 0;
    const value = bucket?.value ?? (counted ? 0 : null);
    return {
      fromDay,
      toDay,
      value,
      sampleSize,
      lowSample: value !== null && !counted && sampleSize < MIN_SAMPLE_SIZE,
      partial: partialFromDays.includes(fromDay),
    };
  });
}

/**
 * Builds the cells of the trend table of one metric, row by row.
 *
 * @remarks
 * A row has the period, the value ("no data" for an empty bucket), the sample
 * size, and the notes: low sample and partial period.
 *
 * @param metric - How the page shows the metric.
 * @param buckets - The expected buckets of the trend.
 * @param loadDay - UTC midnight of the load day, in milliseconds.
 * @returns The texts of the cells, in reading order.
 */
function trendCells(
  metric: MetricOnPage,
  buckets: readonly BucketOnPage[],
  loadDay: number,
): string[] {
  const dayOf = (offset: number): string =>
    dayFormat.format(new Date(loadDay + offset * DAY_MS));

  return buckets.flatMap(
    ({ fromDay, toDay, value, sampleSize, lowSample, partial }) => {
      const notes: string[] = [];
      if (lowSample) {
        notes.push('low sample');
      }
      if (partial) {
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
    },
  );
}

/** One drawn shape of a chart: its numeric attributes and whether it is de-emphasized. */
interface Shape {
  readonly values: readonly number[];
  readonly faint: boolean;
}

/**
 * Reads numeric attributes of the matched SVG shapes, and whether each has
 * its de-emphasis class.
 *
 * @param shapes - The shapes to read.
 * @param names - The names of the numeric attributes.
 * @param faintClass - The class of a de-emphasized shape.
 * @returns The shapes in document order.
 */
async function readShapes(
  shapes: Locator,
  names: readonly string[],
  faintClass = '',
): Promise<Shape[]> {
  return shapes.evaluateAll(
    (elements, [keys, className]) =>
      elements.map((element) => ({
        values: keys.map((key) => Number(element.getAttribute(key))),
        faint: className !== '' && element.classList.contains(className),
      })),
    [names, faintClass] as const,
  );
}

/**
 * Checks the trend chart of one metric against the expected buckets.
 *
 * @remarks
 * The buckets share the width of the chart equally, oldest on the left. Every
 * bucket with a value has a point in the middle of its slot, hollow for a low
 * sample, at a height above the zero line in proportion to its value; an
 * empty bucket has no point. A line joins every two neighbouring buckets that
 * both have a value, de-emphasized if either is a low sample. Every partial
 * bucket has a band over its slot (FR-003, research.md R16). The heights are
 * compared as proportions of the highest point, so that the check does not
 * depend on the margins of the drawing.
 *
 * @param card - The card of the metric.
 * @param buckets - The expected buckets of the trend.
 */
async function expectChart(
  card: Locator,
  buckets: readonly BucketOnPage[],
): Promise<void> {
  const chart = card.locator('svg.trend-chart__plot');
  const viewBox = (await chart.getAttribute('viewBox')) ?? '';
  const slot = Number(viewBox.split(' ')[2]) / buckets.length;
  const centre = (index: number): number => (index + 0.5) * slot;
  const [baseline] = (
    await readShapes(chart.locator('.trend-chart__baseline'), ['y1'])
  )[0].values;

  const valued = buckets.flatMap((bucket, index) =>
    bucket.value === null ? [] : [{ ...bucket, value: bucket.value, index }],
  );
  const highest = Math.max(...valued.map((bucket) => bucket.value));

  const points = chart.locator('.trend-chart__point');
  await expect(points).toHaveCount(valued.length);
  const drawn = await readShapes(
    points,
    ['cx', 'cy'],
    'trend-chart__point--low-sample',
  );
  const tallest = Math.max(...drawn.map(({ values }) => baseline - values[1]));
  valued.forEach((bucket, position) => {
    const { values, faint } = drawn[position];
    const name = `point of bucket ${bucket.fromDay}`;
    expect(values[0], name).toBeCloseTo(centre(bucket.index), 3);
    const height = baseline - values[1];
    if (highest === 0) {
      expect(height, name).toBeCloseTo(0, 3);
    } else {
      expect(height / tallest, name).toBeCloseTo(bucket.value / highest, 3);
    }
    expect(faint, name).toBe(bucket.lowSample);
  });

  const joined = valued.slice(1).flatMap((end, position) => {
    const start = valued[position];
    return end.index === start.index + 1
      ? [{ start, end, faint: start.lowSample || end.lowSample }]
      : [];
  });
  const segments = chart.locator('.trend-chart__segment');
  await expect(segments).toHaveCount(joined.length);
  const lines = await readShapes(
    segments,
    ['x1', 'x2'],
    'trend-chart__segment--low-sample',
  );
  joined.forEach(({ start, end, faint }, position) => {
    const name = `line from bucket ${start.fromDay}`;
    expect(lines[position].values[0], name).toBeCloseTo(centre(start.index), 3);
    expect(lines[position].values[1], name).toBeCloseTo(centre(end.index), 3);
    expect(lines[position].faint, name).toBe(faint);
  });

  const partial = buckets.flatMap((bucket, index) =>
    bucket.partial ? [index] : [],
  );
  const bands = await readShapes(chart.locator('.trend-chart__partial'), [
    'x',
    'width',
  ]);
  expect(bands, 'partial bands').toHaveLength(partial.length);
  partial.forEach((index, position) => {
    expect(bands[position].values[0], 'partial band').toBeCloseTo(
      index * slot,
      3,
    );
    expect(bands[position].values[1], 'partial band').toBeCloseTo(slot, 3);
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
        const buckets = bucketsOf(metric, expected, window);
        await test.step(`${window} days: ${metric.name}`, async () => {
          await expectHeadline(card, metric, expected);
          await expect(
            card.locator('.trend-chart__table tbody tr > *'),
          ).toHaveText(trendCells(metric, buckets, loadDay));
          // The table above has the data of the window, so the chart, drawn
          // from the same buckets, is read only now.
          await expectChart(card, buckets);
        });
      }
    }
  }
});
