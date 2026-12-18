import { expect, test } from '@playwright/test';
import { EXPECTED_AI_WORKFLOW } from '../../../tools/seed/golden/expected-ai-workflow';
import { countOf, metricCard } from './support/delivery-page';

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

test('001/US2-AS3 shows the AI review escape rate and the number of escaped findings', async ({
  page,
}) => {
  await page.goto('/');

  // FR-002: the default window is 30 days.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  const { status, value, sampleSize, findingCount } =
    EXPECTED_AI_WORKFLOW[30].aiReviewEscapeRate;
  // The escape rate of `base` has a value above zero in 30 days, from the
  // escaped finding of #118; a change of the dataset that breaks this needs a
  // change of this test.
  expect(status).toBe('ok');
  if (value === null) {
    throw new Error(
      'The AI review escape rate has no expected value in 30 days.',
    );
  }
  expect(value).toBeGreaterThan(0);
  expect(findingCount).toBeGreaterThan(0);

  const section = page.getByRole('region', {
    name: 'AI workflow',
    exact: true,
  });
  const card = metricCard(page, section, 'AI review escape rate');

  // FR-011: the share of reviewed changes with at least one escaped finding.
  await expect(card.locator('.metric-card__value')).toHaveText(
    percent.format(value),
  );
  await expect(card.locator('.metric-card__sample')).toHaveText(
    `Sample size: ${countOf(sampleSize, ['change', 'changes'])}`,
  );

  // FR-011: the number of escaped findings.
  const details = card.locator('.metric-card__detail');
  await expect(details.locator('dt')).toHaveText(['Escaped findings']);
  await expect(details.locator('dd')).toHaveText([String(findingCount)]);
});
