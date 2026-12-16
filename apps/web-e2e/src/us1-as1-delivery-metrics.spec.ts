import { expect, test } from '@playwright/test';
import type { Delivery } from '@ai-native-sdlc/contracts';
import { EXPECTED_DELIVERY } from '../../../tools/seed/golden/expected-delivery';

/** The number format of the page for hours and deployments per week. */
const oneDecimal = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** How the page names and shows one delivery metric. */
interface MetricOnPage {
  readonly key: keyof Delivery;
  /** The name on the metric card. */
  readonly name: string;
  /** Formats the headline value as the card shows it. */
  readonly format: (value: number) => string;
  /** What the sample counts, singular and plural. */
  readonly sampleOf: readonly [one: string, other: string];
}

/** Shows hours with at most one decimal, for example `34.5 h`. */
const hours = (value: number): string => `${oneDecimal.format(value)} h`;

/** Shows deployments per week with at most one decimal. */
const perWeek = (value: number): string =>
  `${oneDecimal.format(value)} per week`;

/** Shows a ratio as a percentage with at most one decimal, for example `35.7%`. */
const ratio = (value: number): string => percent.format(value);

/** The two groups of the page and their metrics, in order (FR-001). */
const GROUPS: readonly {
  readonly title: string;
  readonly metrics: readonly MetricOnPage[];
}[] = [
  {
    title: 'Delivery throughput',
    metrics: [
      {
        key: 'changeLeadTime',
        name: 'Change lead time',
        format: hours,
        sampleOf: ['change', 'changes'],
      },
      {
        key: 'deploymentFrequency',
        name: 'Deployment frequency',
        format: perWeek,
        sampleOf: ['deployment', 'deployments'],
      },
      {
        key: 'failedDeploymentRecoveryTime',
        name: 'Failed deployment recovery time',
        format: hours,
        sampleOf: ['incident', 'incidents'],
      },
    ],
  },
  {
    title: 'Delivery instability',
    metrics: [
      {
        key: 'changeFailRate',
        name: 'Change fail rate',
        format: ratio,
        sampleOf: ['deployment', 'deployments'],
      },
      {
        key: 'deploymentReworkRate',
        name: 'Deployment rework rate',
        format: ratio,
        sampleOf: ['deployment', 'deployments'],
      },
    ],
  },
];

test('001/US1-AS1 shows the five delivery metrics with sample sizes', async ({
  page,
  context,
}) => {
  // FR-027: the visitor has no session and is not sent to a sign-in page.
  expect(await context.cookies()).toEqual([]);
  await page.goto('/');
  expect(new URL(page.url()).pathname).toBe('/');

  // FR-002: the default window is 30 days.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  const expected = EXPECTED_DELIVERY[30];

  for (const group of GROUPS) {
    const region = page.getByRole('region', { name: group.title, exact: true });
    await expect(region.getByRole('heading', { level: 3 })).toHaveText(
      group.metrics.map((metric) => metric.name),
    );

    for (const metric of group.metrics) {
      const { status, value, sampleSize } = expected[metric.key];
      // Every delivery metric of `base` has a value in 30 days; a change of
      // the dataset that breaks this needs a change of this test.
      expect(status, metric.name).toBe('ok');
      if (value === null) {
        throw new Error(`${metric.name} has no expected value in 30 days.`);
      }
      const card = region.getByRole('article').filter({
        has: page.getByRole('heading', {
          level: 3,
          name: metric.name,
          exact: true,
        }),
      });
      const [one, other] = metric.sampleOf;

      await expect(card.locator('.metric-card__value')).toHaveText(
        metric.format(value),
      );
      await expect(card.locator('.metric-card__sample')).toHaveText(
        `Sample size: ${sampleSize} ${sampleSize === 1 ? one : other}`,
      );
    }
  }
});
