import type { Locator, Page } from '@playwright/test';
import type { Delivery } from '@ai-native-sdlc/contracts';

/** The number format of the page for hours and deployments per week. */
const oneDecimal = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** Shows hours with at most one decimal, for example `34.5 h`. */
const hours = (value: number): string => `${oneDecimal.format(value)} h`;

/** Shows deployments per week with at most one decimal. */
const perWeek = (value: number): string =>
  `${oneDecimal.format(value)} per week`;

/** Shows a ratio as a percentage with at most one decimal, for example `35.7%`. */
const ratio = (value: number): string => percent.format(value);

/**
 * Shows a count with its item name, singular for one.
 *
 * @param count - The number of items.
 * @param names - The item name, singular and plural.
 * @returns The count and the item name, for example `1 deployment`.
 */
export function countOf(
  count: number,
  [one, other]: readonly [one: string, other: string],
): string {
  return `${count} ${count === 1 ? one : other}`;
}

/** How the page names and shows one delivery metric. */
export interface MetricOnPage {
  readonly key: keyof Delivery;
  /** The name on the metric card. */
  readonly name: string;
  /** Formats the headline value as the card shows it. */
  readonly format: (value: number) => string;
  /**
   * Formats the value of a trend bucket as the data table shows it.
   *
   * @remarks
   * A bucket of deployment frequency counts deployments, not deployments per
   * week (contracts/dashboard-api.md "Rules").
   */
  readonly formatBucket: (value: number) => string;
  /** What the sample counts, singular and plural. */
  readonly sampleOf: readonly [one: string, other: string];
}

/** The two groups of the delivery section and their metrics, in order (FR-001). */
export const DELIVERY_GROUPS: readonly {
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
        formatBucket: hours,
        sampleOf: ['change', 'changes'],
      },
      {
        key: 'deploymentFrequency',
        name: 'Deployment frequency',
        format: perWeek,
        formatBucket: (value) => countOf(value, ['deployment', 'deployments']),
        sampleOf: ['deployment', 'deployments'],
      },
      {
        key: 'failedDeploymentRecoveryTime',
        name: 'Failed deployment recovery time',
        format: hours,
        formatBucket: hours,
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
        formatBucket: ratio,
        sampleOf: ['deployment', 'deployments'],
      },
      {
        key: 'deploymentReworkRate',
        name: 'Deployment rework rate',
        format: ratio,
        formatBucket: ratio,
        sampleOf: ['deployment', 'deployments'],
      },
    ],
  },
];

/**
 * Finds the region of a group of delivery metrics by its title.
 *
 * @param page - The dashboard page.
 * @param title - The title of the group, for example `Delivery throughput`.
 * @returns The region of the group.
 */
export function deliveryGroup(page: Page, title: string): Locator {
  return page.getByRole('region', { name: title, exact: true });
}

/**
 * Finds the card of one metric by the name in its heading.
 *
 * @param page - The dashboard page.
 * @param scope - The region that holds the card.
 * @param name - The name of the metric.
 * @returns The card of the metric.
 */
export function metricCard(page: Page, scope: Locator, name: string): Locator {
  return scope.getByRole('article').filter({
    has: page.getByRole('heading', { level: 3, name, exact: true }),
  });
}
