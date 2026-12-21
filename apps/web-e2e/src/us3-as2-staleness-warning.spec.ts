import { expect, test } from '@playwright/test';
import { dashboardResponseSchema } from '@ai-native-sdlc/contracts';
import { EXPECTED_DELIVERY } from '../../../tools/seed/golden/expected-delivery';
import {
  DELIVERY_GROUPS,
  deliveryGroup,
  metricCard,
} from './support/delivery-page';
import { baseLoadPeriod, describeWithDataset } from './support/seed';

/** One minute in milliseconds. */
const MINUTE_MS = 60 * 1000;

/** How far `stale` moves every timestamp of `base` back (tools/seed/golden/README.md). */
const STALE_SHIFT_MS = 24 * 60 * MINUTE_MS;

describeWithDataset('stale', 'data that is out of date', () => {
  test('001/US3-AS2 shows a staleness warning with the last collected data', async ({
    page,
  }) => {
    // `beforeEach` has loaded `stale` by now, after the global setup loaded
    // `base`, so the load lies between these two times.
    const loadedAfter = baseLoadPeriod().from;
    const loadedBefore = new Date();

    const firstResponse = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/api/v1/dashboard'),
    );
    await page.goto('/');
    const { meta } = dashboardResponseSchema.parse(
      await (await firstResponse).json(),
    );

    // FR-020: the values of the last collected data are still shown. `stale`
    // has the same values as `base`. FR-002: the default window is 30 days.
    await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
    for (const group of DELIVERY_GROUPS) {
      const region = deliveryGroup(page, group.title);
      for (const metric of group.metrics) {
        const { value } = EXPECTED_DELIVERY[30][metric.key];
        // A change of the dataset that breaks this needs a change of this test.
        if (value === null) {
          throw new Error(`${metric.name} has no expected value in 30 days.`);
        }
        await expect(
          metricCard(page, region, metric.name).locator('.metric-card__value'),
        ).toHaveText(metric.format(value));
      }
    }

    // FR-019: the header shows the time of the last successful collection. In
    // `stale` that run finished 24 hours before the load, so the expected time
    // does not rely on what the API reports.
    const time = page.getByRole('banner').locator('time');
    await expect(time).toBeVisible();
    const lastUpdated = new Date((await time.getAttribute('datetime')) ?? '');
    expect(lastUpdated.getTime()).toBeGreaterThanOrEqual(
      loadedAfter.getTime() - STALE_SHIFT_MS,
    );
    expect(lastUpdated.getTime()).toBeLessThanOrEqual(
      loadedBefore.getTime() - STALE_SHIFT_MS,
    );

    // The condition of the scenario: that time is older than twice the refresh
    // interval.
    const ageMinutes = (Date.now() - lastUpdated.getTime()) / MINUTE_MS;
    expect(ageMinutes).toBeGreaterThan(2 * meta.refreshIntervalMinutes);

    // FR-019, SC-004: the visible staleness warning, together with the values
    // above. The load error of the page has the same role, so the text tells
    // them apart. The locator matches only one element, so this also shows that
    // there is no load error next to the warning.
    const warning = page.getByRole('alert');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('the data is out of date');
  });
});
