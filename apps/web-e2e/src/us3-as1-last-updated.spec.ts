import { expect, test } from '@playwright/test';
import { dashboardResponseSchema } from '@ai-native-sdlc/contracts';
import { baseLoadPeriod } from './support/seed';

/** One minute in milliseconds. */
const MINUTE_MS = 60 * 1000;

/** How much older than the refresh interval the data may be (001/US3-AS1). */
const ALLOWED_DELAY_MINUTES = 10;

/** The format of the page for the time of the last update, in UTC. */
const lastUpdatedFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

test('001/US3-AS1 shows when the data was last updated', async ({ page }) => {
  const firstResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('/api/v1/dashboard'),
  );
  await page.goto('/');
  const { meta } = dashboardResponseSchema.parse(
    await (await firstResponse).json(),
  );

  // FR-019: the header shows a time, exact in `datetime` and to the minute in
  // the text.
  const time = page.getByRole('banner').locator('time');
  await expect(time).toBeVisible();
  const lastUpdated = new Date((await time.getAttribute('datetime')) ?? '');

  // It is the completion time of the last successful run of `base`, which
  // finishes at the load time (tools/seed/golden/README.md "Anchoring"). The
  // global setup measured the period of the load, so this does not rely on
  // what the API reports. The other runs of `base` and the time of the request
  // lie outside the period.
  const load = baseLoadPeriod();
  expect(lastUpdated.getTime()).toBeGreaterThanOrEqual(load.from.getTime());
  expect(lastUpdated.getTime()).toBeLessThanOrEqual(load.to.getTime());
  await expect(page.getByRole('banner').getByText('Last updated:')).toHaveText(
    `Last updated: ${lastUpdatedFormat.format(lastUpdated)} UTC`,
  );

  // The time is no older than the refresh interval plus 10 minutes.
  const ageMinutes = (Date.now() - lastUpdated.getTime()) / MINUTE_MS;
  expect(ageMinutes).toBeLessThanOrEqual(
    meta.refreshIntervalMinutes + ALLOWED_DELAY_MINUTES,
  );

  // No staleness warning, and no load error, which has the same role. The
  // warning would appear together with the time, which is visible by now.
  await expect(page.getByRole('alert')).toHaveCount(0);
});
