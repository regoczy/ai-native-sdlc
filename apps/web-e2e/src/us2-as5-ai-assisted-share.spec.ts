import { expect, test } from '@playwright/test';
import { EXPECTED_AI_WORKFLOW } from '../../../tools/seed/golden/expected-ai-workflow';
import { countOf, metricCard } from './support/delivery-page';

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

test('001/US2-AS5 shows the share and count of AI-assisted changes as context', async ({
  page,
}) => {
  await page.goto('/');

  // FR-002: the default window is 30 days.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  const { status, value, sampleSize, count } =
    EXPECTED_AI_WORKFLOW[30].aiAssistedShare;
  // The AI-assisted share of `base` has a value in 30 days, and not every
  // merged change is AI-assisted, so the count differs from the sample size;
  // a change of the dataset that breaks this needs a change of this test.
  expect(status).toBe('ok');
  if (value === null) {
    throw new Error('The AI-assisted share has no expected value in 30 days.');
  }
  expect(count).toBeLessThan(sampleSize);

  const section = page.getByRole('region', {
    name: 'AI workflow',
    exact: true,
  });
  const card = metricCard(page, section, 'AI-assisted share');

  // FR-008: the share of AI-assisted changes among the merged changes.
  await expect(card.locator('.metric-card__value')).toHaveText(
    percent.format(value),
  );
  await expect(card.locator('.metric-card__sample')).toHaveText(
    `Sample size: ${countOf(sampleSize, ['change', 'changes'])}`,
  );

  // FR-008: the absolute count of AI-assisted changes.
  const details = card.locator('.metric-card__detail');
  await expect(details.locator('dt')).toHaveText(['AI-assisted changes']);
  await expect(details.locator('dd')).toHaveText([String(count)]);

  // FR-008: the share is shown as context for the other metrics.
  await expect(card.locator('.ai-workflow-section__context')).toHaveText(
    'Context for the other metrics.',
  );
});
