import { expect, test } from '@playwright/test';
import { dashboardResponseSchema } from '@ai-native-sdlc/contracts';
import {
  EXPECTED_SCENARIO_COVERAGE,
  EXPECTED_SPEC_REFERENCE_SHARE,
} from '../../../tools/seed/golden/expected-ai-workflow';
import { countOf, metricCard } from './support/delivery-page';

/** One day in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** One minute in milliseconds. */
const MINUTE_MS = 60 * 1000;

/** The number format of the page for ratios. */
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
});

/** The format of the page for the creation time of a traceability report. */
const snapshotTimeFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

test('001/US2-AS4 shows the spec reference share and the scenario coverage', async ({
  page,
}) => {
  // The creation time of the report is a day offset and a time: day 0 is the
  // UTC day of `asOf`, the end of the loaded dataset
  // (tools/seed/golden/README.md "Anchoring").
  const firstResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('/api/v1/dashboard'),
  );
  await page.goto('/');
  const { meta } = dashboardResponseSchema.parse(
    await (await firstResponse).json(),
  );
  if (meta.asOf === null) {
    throw new Error('The golden dataset has no successful collection run.');
  }
  const asOf = new Date(meta.asOf);
  const loadDay = Date.UTC(
    asOf.getUTCFullYear(),
    asOf.getUTCMonth(),
    asOf.getUTCDate(),
  );

  const coverage = EXPECTED_SCENARIO_COVERAGE;
  // Both metrics of `base` have a value, and some scenarios are uncovered; a
  // change of the dataset that breaks this needs a change of this test.
  expect(coverage.status).toBe('ok');
  expect(coverage.uncoveredScenarioIds.length).toBeGreaterThan(0);
  const [hours, minutes] = coverage.snapshot.generatedTime
    .split(':')
    .map(Number);
  const generatedAt = new Date(
    loadDay +
      coverage.snapshot.generatedDay * DAY_MS +
      (hours * 60 + minutes) * MINUTE_MS,
  );

  const section = page.getByRole('region', {
    name: 'Traceability',
    exact: true,
  });
  const shareCard = metricCard(page, section, 'Spec reference share');
  const coverageCard = metricCard(page, section, 'Scenario coverage');

  // FR-002: the default window is 30 days. Scenario coverage is a snapshot of
  // main, so its card is the same in every window (FR-003, Assumptions).
  await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
  for (const window of [30, 7] as const) {
    if (window !== 30) {
      await page.getByRole('radio', { name: `${window} days` }).check();
      await expect(page).toHaveURL(new RegExp(`[?&]window=${window}(&|$)`));
    }

    // FR-013: the share of the changes merged in the window that reference
    // at least one spec ID.
    const share = EXPECTED_SPEC_REFERENCE_SHARE[window];
    expect(share.status).toBe('ok');
    if (share.value === null) {
      throw new Error(
        `The spec reference share has no expected value in ${window} days.`,
      );
    }
    await expect(shareCard.locator('.metric-card__value')).toHaveText(
      percent.format(share.value),
    );
    await expect(shareCard.locator('.metric-card__sample')).toHaveText(
      `Sample size: ${countOf(share.sampleSize, ['change', 'changes'])}`,
    );

    // FR-013: the share of acceptance scenarios covered by at least one
    // automated test, with the commit and the creation time of its snapshot
    // and the uncovered scenario IDs.
    await expect(coverageCard.locator('.metric-card__value')).toHaveText(
      percent.format(coverage.value),
    );
    await expect(coverageCard.locator('.metric-card__sample')).toHaveText(
      `Sample size: ${countOf(coverage.sampleSize, ['scenario', 'scenarios'])}`,
    );
    await expect(
      coverageCard.locator('.traceability-section__snapshot-note'),
    ).toHaveText('Snapshot of main, not limited to the selected period.');
    const details = coverageCard.locator('.metric-card__detail');
    await expect(details.locator('dt')).toHaveText([
      'Commit',
      'Report created',
      'Uncovered scenarios',
    ]);
    await expect(details.locator('dd')).toHaveText([
      coverage.snapshot.commitSha.slice(0, 7),
      `${snapshotTimeFormat.format(generatedAt)} UTC`,
      coverage.uncoveredScenarioIds.join(', '),
    ]);

    // Scenario coverage has no trend.
    await expect(coverageCard.locator('.trend-chart__table')).toHaveCount(0);
  }
});
