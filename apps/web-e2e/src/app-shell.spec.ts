import { expect, test } from '@playwright/test';

test('serves the dashboard application', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { level: 1, name: 'Delivery metrics' }),
  ).toBeVisible();
});
