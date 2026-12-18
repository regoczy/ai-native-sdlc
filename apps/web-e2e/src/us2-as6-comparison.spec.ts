import { expect, test } from '@playwright/test';
import { CORRELATION_NOTE, metricDefinitions } from '@ai-native-sdlc/metrics';
import { EXPECTED_MIXED_COMPARISON } from '../../../tools/seed/golden/expected-ai-workflow';
import { countOf } from './support/delivery-page';
import { describeWithDataset } from './support/seed';

/** The number format of the page for hours. */
const oneDecimal = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** The compared metrics in the order of the page, with the format of their values. */
const COMPARED_METRICS = [
  {
    key: 'changeLeadTime',
    format: (value: number) => `${oneDecimal.format(value)} h`,
  },
  {
    key: 'followUpFixRate',
    format: (value: number) => percent.format(value),
  },
] as const;

describeWithDataset(
  'mixed',
  'comparison of AI-assisted and other changes',
  () => {
    test('001/US2-AS6 compares AI-assisted and other changes side by side', async ({
      page,
    }) => {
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

      for (const [index, { key, format }] of COMPARED_METRICS.entries()) {
        const expected = EXPECTED_MIXED_COMPARISON[30][key];
        // Both groups of `mixed` reach the minimum sample size in 30 days; a
        // change of the dataset that breaks this needs a change of this test.
        if (expected.status !== 'available') {
          throw new Error(
            `The comparison of ${key} is not available in 30 days.`,
          );
        }
        const metric = metrics.nth(index);

        // FR-014: the comparison chart, AI-assisted first, each group with its
        // value and its sample size.
        const groups = metric.locator('.comparison-section__group');
        await expect(groups.locator('dt')).toHaveText([
          'AI-assisted',
          'Other changes',
        ]);
        await expect(groups.locator('.comparison-section__value')).toHaveText([
          format(expected.aiAssisted.value),
          format(expected.other.value),
        ]);
        await expect(groups.locator('.comparison-section__sample')).toHaveText([
          countOf(expected.aiAssisted.sampleSize, ['change', 'changes']),
          countOf(expected.other.sampleSize, ['change', 'changes']),
        ]);
        await expect(groups.locator('.comparison-section__bar')).toHaveCount(2);
        await expect(metric).not.toContainText('no comparison group available');
      }

      // Side by side: in the desktop viewport both metrics are in one row.
      const [leadTime, fixRate] = await Promise.all(
        [0, 1].map((index) => metrics.nth(index).boundingBox()),
      );
      if (leadTime === null || fixRate === null) {
        throw new Error('A compared metric is not shown.');
      }
      expect(fixRate.y).toBe(leadTime.y);
      expect(fixRate.x).toBeGreaterThan(leadTime.x + leadTime.width);

      // FR-016: the note that the comparison shows correlation, not cause.
      await expect(section.locator('.comparison-section__note')).toHaveText(
        CORRELATION_NOTE,
      );
    });
  },
);
