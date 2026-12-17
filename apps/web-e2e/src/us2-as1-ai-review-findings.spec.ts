import { expect, test } from '@playwright/test';
import { EXPECTED_AI_WORKFLOW } from '../../../tools/seed/golden/expected-ai-workflow';
import { countOf, metricCard } from './support/delivery-page';

/** The number format of the page for values per change. */
const oneDecimal = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

test('001/US2-AS1 shows AI review findings per reviewed change and their severity distribution', async ({
  page,
}) => {
  await page.goto('/');

  // FR-002: the default window is 30 days.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  const { status, value, sampleSize, bySeverity } =
    EXPECTED_AI_WORKFLOW[30].aiReviewFindings;
  // AI review findings of `base` have a value in 30 days; a change of the
  // dataset that breaks this needs a change of this test.
  expect(status).toBe('ok');
  if (value === null) {
    throw new Error('AI review findings have no expected value in 30 days.');
  }

  const section = page.getByRole('region', {
    name: 'AI workflow',
    exact: true,
  });
  const card = metricCard(page, section, 'AI review findings per change');

  // FR-009: the average number of findings per reviewed change.
  await expect(card.locator('.metric-card__value')).toHaveText(
    `${oneDecimal.format(value)} per change`,
  );
  await expect(card.locator('.metric-card__sample')).toHaveText(
    `Sample size: ${countOf(sampleSize, ['change', 'changes'])}`,
  );

  // FR-009: the distribution by severity, with the findings that have none.
  const details = card.locator('.metric-card__detail');
  await expect(details.locator('dt')).toHaveText([
    'High severity',
    'Medium severity',
    'Low severity',
    'No severity given',
  ]);
  await expect(details.locator('dd')).toHaveText(
    [
      bySeverity.high,
      bySeverity.medium,
      bySeverity.low,
      bySeverity.unspecified,
    ].map(String),
  );
});
