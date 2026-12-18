import { expect, test } from '@playwright/test';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts';
import { CORRELATION_NOTE, metricDefinitions } from '@ai-native-sdlc/metrics';
import { EXPECTED_AI_WORKFLOW } from '../../../tools/seed/golden/expected-ai-workflow';
import { EXPECTED_DELIVERY } from '../../../tools/seed/golden/expected-delivery';

/**
 * The number of changes of `base` that are not AI-assisted, from the
 * hand-calculated AI-assisted share of the 90-day window.
 *
 * @remarks
 * These are #103, #110, and #124 (tools/seed/golden/README.md). Every change
 * in the sample of a compared metric in 30 days is merged in the 90-day
 * window, so no such sample has more changes that are not AI-assisted.
 */
const NOT_AI_ASSISTED_CHANGES =
  EXPECTED_AI_WORKFLOW[90].aiAssistedShare.sampleSize -
  EXPECTED_AI_WORKFLOW[90].aiAssistedShare.count;

/**
 * The compared metrics in the order of the page, with the name of the metric
 * in the explanation and the sample size of both groups together in 30 days.
 */
const COMPARED_METRICS = [
  {
    key: 'changeLeadTime',
    nameInText: 'change lead time',
    sampleSize: EXPECTED_DELIVERY[30].changeLeadTime.sampleSize,
  },
  {
    key: 'followUpFixRate',
    nameInText: 'follow-up fix rate',
    sampleSize: EXPECTED_AI_WORKFLOW[30].followUpFixRate.sampleSize,
  },
] as const;

test('001/US2-AS7 shows no comparison group available and no chart', async ({
  page,
}) => {
  // In `base`, fewer changes than the minimum sample size are not AI-assisted,
  // while the AI-assisted group of each compared metric reaches it in 30 days,
  // so only the group of other changes is below the minimum. A change of the
  // dataset that breaks this needs a change of this test.
  expect(NOT_AI_ASSISTED_CHANGES).toBeLessThan(MIN_SAMPLE_SIZE);
  for (const { sampleSize } of COMPARED_METRICS) {
    expect(sampleSize - NOT_AI_ASSISTED_CHANGES).toBeGreaterThanOrEqual(
      MIN_SAMPLE_SIZE,
    );
  }

  await page.goto('/');

  // FR-002: the default window is 30 days.
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();

  const section = page.getByRole('region', {
    name: 'AI-assisted and other changes',
    exact: true,
  });
  const metrics = section.getByRole('article');
  await expect(metrics.getByRole('heading', { level: 3 })).toHaveText(
    COMPARED_METRICS.map(({ key }) => metricDefinitions[key].name),
  );

  for (const [index, { nameInText }] of COMPARED_METRICS.entries()) {
    const metric = metrics.nth(index);

    // FR-014, SC-008: the text and a short explanation of the missing group.
    await expect(metric.locator('.comparison-section__status')).toHaveText(
      'no comparison group available',
    );
    await expect(metric.locator('.comparison-section__reason')).toHaveText(
      `Fewer than ${MIN_SAMPLE_SIZE} changes in the group of other changes count for ${nameInText} in this period. A comparison needs at least ${MIN_SAMPLE_SIZE} changes in each group.`,
    );

    // FR-014, SC-008: no comparison chart for the metric.
    await expect(metric.locator('.comparison-section__chart')).toHaveCount(0);
  }

  // SC-008: no comparison chart anywhere in the page.
  await expect(page.locator('.comparison-section__chart')).toHaveCount(0);
  await expect(page.locator('.comparison-section__bar')).toHaveCount(0);

  // FR-016: the note is shown whatever the status of the comparisons.
  await expect(section.locator('.comparison-section__note')).toHaveText(
    CORRELATION_NOTE,
  );
});
