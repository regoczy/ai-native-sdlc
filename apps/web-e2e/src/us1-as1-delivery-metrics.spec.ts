import { expect, test } from '@playwright/test';
import { EXPECTED_DELIVERY } from '../../../tools/seed/golden/expected-delivery';
import {
  countOf,
  DELIVERY_GROUPS,
  deliveryGroup,
  metricCard,
} from './support/delivery-page';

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

  for (const group of DELIVERY_GROUPS) {
    const region = deliveryGroup(page, group.title);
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
      const card = metricCard(page, region, metric.name);

      await expect(card.locator('.metric-card__value')).toHaveText(
        metric.format(value),
      );
      await expect(card.locator('.metric-card__sample')).toHaveText(
        `Sample size: ${countOf(sampleSize, metric.sampleOf)}`,
      );
    }
  }
});
