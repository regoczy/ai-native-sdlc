import { expect, test } from '@playwright/test';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts';
import { EXPECTED_DELIVERY } from '../../../tools/seed/golden/expected-delivery';
import { countOf, deliveryGroup, metricCard } from './support/delivery-page';

test('001/US1-AS4 flags a metric below the minimum sample size as insufficient data', async ({
  page,
}) => {
  // In 7 days of `base`, failed deployment recovery time has one resolved
  // incident (tools/seed/golden/README.md). A change of the dataset that lifts
  // it to the minimum sample size needs a change of this test.
  const { status, sampleSize } =
    EXPECTED_DELIVERY[7].failedDeploymentRecoveryTime;
  expect(status).toBe('insufficient_data');
  expect(sampleSize).toBeGreaterThan(0);
  expect(sampleSize).toBeLessThan(MIN_SAMPLE_SIZE);
  expect(sampleSize).not.toBe(
    EXPECTED_DELIVERY[30].failedDeploymentRecoveryTime.sampleSize,
  );

  await page.goto('/');
  await page.getByRole('radio', { name: '7 days' }).check();
  await expect(page).toHaveURL(/[?&]window=7(&|$)/);
  await expect(page.getByRole('radio', { name: '7 days' })).toBeChecked();

  const card = metricCard(
    page,
    deliveryGroup(page, 'Delivery throughput'),
    'Failed deployment recovery time',
  );
  // The sample size is awaited first. It differs from the one of the 30-day
  // window loaded before, so it shows that the card has the data of 7 days.
  await expect(card.locator('.metric-card__sample')).toHaveText(
    `Sample size: ${countOf(sampleSize, ['incident', 'incidents'])}`,
  );
  await expect(card.locator('.metric-card__status')).toHaveText(
    'insufficient data',
  );
  await expect(card.locator('.metric-card__value')).toHaveCount(0);
});
