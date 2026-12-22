import { expect, test } from '@playwright/test';

/**
 * Reads a configuration value that the API under test was started with.
 *
 * @remarks
 * Playwright starts the API with its own environment, which holds the values
 * of `.env` locally and of the workflow in CI.
 *
 * @param name - The name of the environment variable.
 * @returns The value of the variable.
 * @throws An `Error` if the variable is not set.
 */
function configured(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`The end-to-end tests need ${name} in the environment.`);
  }
  return value;
}

test('shows the configured product name, the repository, and the UTC statement in the header', async ({
  page,
}) => {
  await page.goto('/');
  const header = page.getByRole('banner');

  await expect(
    header.getByRole('heading', {
      level: 1,
      name: configured('PRODUCT_NAME'),
      exact: true,
    }),
  ).toBeVisible();
  await expect(header).toContainText(
    `Repository: ${configured('GITHUB_REPOSITORY')}`,
  );
  await expect(header).toContainText('All times are in UTC.');
});

test.describe('on a wide screen', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('places the UTC statement at the right end of the header line', async ({
    page,
  }) => {
    await page.goto('/');
    const header = page.getByRole('banner');
    await expect(header).toContainText(
      `Repository: ${configured('GITHUB_REPOSITORY')}`,
    );

    const statement = header.getByText('All times are in UTC.', {
      exact: true,
    });
    const statementRight = await statement.evaluate(
      (element) => element.getBoundingClientRect().right,
    );
    const contentRight = await header.evaluate(
      (element) =>
        element.getBoundingClientRect().right -
        parseFloat(getComputedStyle(element).paddingRight),
    );

    expect(Math.abs(contentRight - statementRight)).toBeLessThan(1);
  });
});
