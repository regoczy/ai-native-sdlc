import { expect, test, type Locator } from '@playwright/test';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts';
import { metricDefinitions } from '@ai-native-sdlc/metrics';
import { EXPECTED_AI_WORKFLOW } from '../../../tools/seed/golden/expected-ai-workflow';
import { countOf, metricCard } from './support/delivery-page';

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/**
 * Checks the sample size and the two counts that the card of the follow-up
 * fix rate shows whatever the status of the metric (FR-012).
 *
 * @param card - The card of the follow-up fix rate.
 * @param expected - The expected values of the metric in the window shown.
 */
async function expectSampleAndCounts(
  card: Locator,
  expected: (typeof EXPECTED_AI_WORKFLOW)[7]['followUpFixRate'],
): Promise<void> {
  await expect(card.locator('.metric-card__sample')).toHaveText(
    `Sample size: ${countOf(expected.sampleSize, ['change', 'changes'])}`,
  );
  const details = card.locator('.metric-card__detail');
  await expect(details.locator('dt')).toHaveText([
    'Changes under observation',
    'Of them, already with a fix',
  ]);
  await expect(details.locator('dd')).toHaveText([
    String(expected.underObservation.count),
    String(expected.underObservation.alreadyFixed),
  ]);
}

// No acceptance scenario of spec 001 describes the follow-up fix rate card on
// its own (FR-012), so the title names no scenario ID. The test covers
// quickstart.md V2, step 3.
test('shows the follow-up fix rate of the golden dataset with the changes under observation and the 14-day lag', async ({
  page,
}) => {
  const expected30 = EXPECTED_AI_WORKFLOW[30].followUpFixRate;
  const expected7 = EXPECTED_AI_WORKFLOW[7].followUpFixRate;
  // In 30 days of `base` the rate has a value, and in 7 days it has too few
  // changes, with a sample size of its own (tools/seed/golden/README.md). A
  // change of the dataset that breaks this needs a change of this test.
  expect(expected30.status).toBe('ok');
  if (expected30.value === null) {
    throw new Error('The follow-up fix rate has no expected value in 30 days.');
  }
  expect(expected7.status).toBe('insufficient_data');
  expect(expected7.sampleSize).toBeGreaterThan(0);
  expect(expected7.sampleSize).toBeLessThan(MIN_SAMPLE_SIZE);
  expect(expected7.sampleSize).not.toBe(expected30.sampleSize);
  // The changes under observation describe the moment of the data, not the
  // window, so they are the same in both windows.
  expect(expected7.underObservation).toEqual(expected30.underObservation);
  expect(expected30.underObservation.count).toBeGreaterThan(0);

  await page.goto('/');
  // FR-002: the default window is 30 days.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();

  const section = page.getByRole('region', {
    name: 'AI workflow',
    exact: true,
  });
  const card = metricCard(page, section, 'Follow-up fix rate');

  await test.step('30 days: the value, the sample size, and the two counts', async () => {
    await expect(card.locator('.metric-card__value')).toHaveText(
      percent.format(expected30.value as number),
    );
    await expectSampleAndCounts(card, expected30);
  });

  await test.step('the definition opens in place and states the 14-day lag', async () => {
    const definition = metricDefinitions.followUpFixRate;
    const lag = definition.limitations.find((limitation) =>
      limitation.startsWith('The metric lags the others by 14 days'),
    );
    expect(lag, 'the limitation with the 14-day lag').toBeDefined();

    const loadedUrl = page.url();
    const panel = card.locator('.definition-panel');
    const toggle = panel.getByText('Definition', { exact: true });
    await expect(toggle).toBeVisible();
    await expect(panel.locator('.definition-panel__limitations')).toBeHidden();

    await toggle.click();

    await expect(
      panel.locator('.definition-panel__limitations').getByRole('listitem'),
    ).toHaveText([...definition.limitations]);
    await expect(
      panel
        .locator('.definition-panel__limitations')
        .getByRole('listitem')
        .filter({ hasText: lag as string }),
    ).toHaveCount(1);
    expect(page.url(), 'the address of the page').toBe(loadedUrl);
  });

  await test.step('7 days: insufficient data, the sample size, and the same two counts', async () => {
    await page.getByRole('radio', { name: '7 days' }).check();
    await expect(page).toHaveURL(/[?&]window=7(&|$)/);
    // The sample size is awaited first. It differs from the one of the 30-day
    // window, so it shows that the card has the data of 7 days.
    await expectSampleAndCounts(card, expected7);
    await expect(card.locator('.metric-card__status')).toHaveText(
      'insufficient data',
    );
    await expect(card.locator('.metric-card__value')).toHaveCount(0);
  });
});
