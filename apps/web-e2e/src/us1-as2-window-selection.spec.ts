import { expect, test, type Locator } from '@playwright/test';
import {
  dashboardResponseSchema,
  MIN_SAMPLE_SIZE,
  type WindowDays,
} from '@ai-native-sdlc/contracts';
import {
  EXPECTED_AI_WORKFLOW,
  EXPECTED_SPEC_REFERENCE_SHARE,
  type ExpectedAiWorkflow,
} from '../../../tools/seed/golden/expected-ai-workflow';
import {
  EXPECTED_DELIVERY,
  EXPECTED_TREND_BUCKETS,
  type ExpectedMetric,
} from '../../../tools/seed/golden/expected-delivery';
import {
  countOf,
  DELIVERY_GROUPS,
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

/** The number format of the page for values per change. */
const oneDecimal = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

/** Shows a value per change with at most one decimal, for example `1.4 per change`. */
const perChange = (value: number): string =>
  `${oneDecimal.format(value)} per change`;

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** Shows a ratio as a percentage with at most one decimal, for example `35.7%`. */
const ratio = (value: number): string => percent.format(value);

/** How the page names and shows one windowed metric of any section. */
interface CardOnPage extends Omit<MetricOnPage, 'key'> {
  /**
   * Whether a trend bucket counts items instead of averaging them, as the
   * buckets of deployment frequency do: an empty one is 0 and none is a low
   * sample (contracts/dashboard-api.md "Trend").
   */
  readonly counted: boolean;
}

/** One metric card that the test reads in a window, with what it expects. */
interface CardInWindow {
  /** The name of the region that holds the card. */
  readonly region: string;
  readonly metric: CardOnPage;
  /** The hand-calculated values of the metric in the window. */
  readonly expected: ExpectedMetric;
  /**
   * The counts that the card shows next to its value, as label and text, in
   * order; `null` where the test does not read them.
   */
  readonly details: readonly (readonly [label: string, value: string])[] | null;
}

/**
 * Lists the counts that the card of an AI workflow metric shows next to its
 * value (FR-008 to FR-012, contracts/dashboard-api.md "Rules").
 *
 * @param expected - The hand-calculated AI workflow values of the window.
 * @param name - The metric.
 * @returns The labels and the texts of the counts, in the order of the card.
 */
function aiWorkflowDetails(
  expected: ExpectedAiWorkflow,
  name: keyof ExpectedAiWorkflow,
): readonly (readonly [string, string])[] {
  switch (name) {
    case 'aiReviewFindings': {
      const { high, medium, low, unspecified } =
        expected.aiReviewFindings.bySeverity;
      return [
        ['High severity', String(high)],
        ['Medium severity', String(medium)],
        ['Low severity', String(low)],
        ['No severity given', String(unspecified)],
      ];
    }
    case 'reviewFixRounds': {
      const { max } = expected.reviewFixRounds;
      return max === null ? [] : [['Maximum rounds', String(max)]];
    }
    case 'aiReviewEscapeRate':
      return [
        ['Escaped findings', String(expected.aiReviewEscapeRate.findingCount)],
      ];
    case 'followUpFixRate': {
      const { count, alreadyFixed } = expected.followUpFixRate.underObservation;
      return [
        ['Changes under observation', String(count)],
        ['Of them, already with a fix', String(alreadyFixed)],
      ];
    }
    case 'aiAssistedShare':
      return [['AI-assisted changes', String(expected.aiAssistedShare.count)]];
  }
}

/** The AI workflow metrics in the order of the page, with their names and units (FR-008). */
const AI_WORKFLOW_METRICS: readonly {
  readonly key: keyof ExpectedAiWorkflow;
  readonly name: string;
  readonly format: (value: number) => string;
}[] = [
  {
    key: 'aiReviewFindings',
    name: 'AI review findings per change',
    format: perChange,
  },
  { key: 'reviewFixRounds', name: 'Review–fix rounds', format: perChange },
  { key: 'aiReviewEscapeRate', name: 'AI review escape rate', format: ratio },
  { key: 'followUpFixRate', name: 'Follow-up fix rate', format: ratio },
  { key: 'aiAssistedShare', name: 'AI-assisted share', format: ratio },
];

/**
 * Lists every metric card of the page that depends on the window, with its
 * expected values in one window.
 *
 * @remarks
 * These are the five delivery metrics, the five AI workflow metrics, and the
 * spec reference share. The counts next to the value are read for the AI
 * workflow metrics; the spec reference share has none. Scenario coverage is a
 * snapshot of main and is not windowed, so it is not in this list.
 *
 * @param window - The window in days.
 * @returns The cards in the order of the page.
 */
function cardsOf(window: WindowDays): CardInWindow[] {
  const delivery = DELIVERY_GROUPS.flatMap((group) =>
    group.metrics.map((metric): CardInWindow => ({
      region: group.title,
      metric: { ...metric, counted: metric.key === 'deploymentFrequency' },
      expected: EXPECTED_DELIVERY[window][metric.key],
      details: null,
    })),
  );
  const aiWorkflow = AI_WORKFLOW_METRICS.map(
    ({ key, name, format }): CardInWindow => ({
      region: 'AI workflow',
      metric: {
        name,
        format,
        formatBucket: format,
        sampleOf: ['change', 'changes'],
        counted: false,
      },
      expected: EXPECTED_AI_WORKFLOW[window][key],
      details: aiWorkflowDetails(EXPECTED_AI_WORKFLOW[window], key),
    }),
  );
  const specReferenceShare: CardInWindow = {
    region: 'Traceability',
    metric: {
      name: 'Spec reference share',
      format: ratio,
      formatBucket: ratio,
      sampleOf: ['change', 'changes'],
      counted: false,
    },
    expected: EXPECTED_SPEC_REFERENCE_SHARE[window],
    details: [],
  };
  return [...delivery, ...aiWorkflow, specReferenceShare];
}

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
 * empty bucket has no value, except for a counted metric such as deployment
 * frequency, whose bucket counts deployments and is 0. A bucket with a value
 * below the minimum sample size is a low sample, except for a counted metric
 * (contracts/dashboard-api.md "Trend").
 *
 * @param metric - How the page shows the metric.
 * @param expected - The hand-calculated values of the metric in the window.
 * @param window - The window in days.
 * @returns The buckets of the trend.
 */
function bucketsOf(
  metric: CardOnPage,
  expected: ExpectedMetric,
  window: WindowDays,
): BucketOnPage[] {
  const { count, partialFromDays } = EXPECTED_TREND_BUCKETS[window];
  const length = window === 90 ? 7 : 1;
  const { counted } = metric;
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
  metric: CardOnPage,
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
  metric: CardOnPage,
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

  // Scenario coverage is a snapshot of main, not a windowed metric (FR-013):
  // its card must stay as the default window of 30 days shows it.
  // `001/US2-AS4` checks that card against the golden dataset.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  const coverageCard = metricCard(
    page,
    page.getByRole('region', { name: 'Traceability', exact: true }),
    'Scenario coverage',
  );
  const coverageTexts = coverageCard.locator(
    '.metric-card__value, .metric-card__sample, .metric-card__detail dd',
  );
  await expect(coverageTexts.first()).toBeVisible();
  const coverageAt30 = await coverageTexts.allTextContents();

  for (const window of [7, 90] as const) {
    await page.getByRole('radio', { name: `${window} days` }).check();
    await expect(page).toHaveURL(new RegExp(`[?&]window=${window}(&|$)`));
    await expect(
      page.getByRole('radio', { name: `${window} days` }),
    ).toBeChecked();

    for (const { region, metric, expected, details } of cardsOf(window)) {
      const card = metricCard(
        page,
        page.getByRole('region', { name: region, exact: true }),
        metric.name,
      );
      const buckets = bucketsOf(metric, expected, window);
      await test.step(`${window} days: ${metric.name}`, async () => {
        await expectHeadline(card, metric, expected);
        if (details !== null) {
          const shown = card.locator('.metric-card__detail');
          await expect(shown.locator('dt')).toHaveText(
            details.map(([label]) => label),
          );
          await expect(shown.locator('dd')).toHaveText(
            details.map(([, value]) => value),
          );
        }
        await expect(
          card.locator('.trend-chart__table tbody tr > *'),
        ).toHaveText(trendCells(metric, buckets, loadDay));
        // The table above has the data of the window, so the chart, drawn
        // from the same buckets, is read only now.
        await expectChart(card, buckets);
      });
    }

    await test.step(`${window} days: Scenario coverage`, async () => {
      await expect(coverageTexts).toHaveText(coverageAt30);
    });
  }
});
