import { type BrowserContext, expect, test } from '@playwright/test';
import { SignJWT } from 'jose';
import { SIGN_IN_ENV } from './support/environment';
import { baseLoadPeriod } from './support/seed';

/** One minute in milliseconds. */
const MINUTE_MS = 60 * 1000;

/** The format of the page for the times of a collection run, in UTC. */
const runTimeFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

/** Shows a time of a run, for example `Dec 16, 2026, 09:05 UTC`. */
const runTime = (time: number): string => `${runTimeFormat.format(time)} UTC`;

/** The names of the item counts of a run, in the order of the page. */
const ITEM_NAMES = [
  'Changes',
  'AI review rounds',
  'Findings',
  'Deployments',
  'Incidents',
  'Scenarios',
];

/** A collection run as the page shows it. */
interface RunOnPage {
  readonly started: string;
  readonly finished: string;
  readonly trigger: string;
  /** The outcome, followed by the error summary of a failed run. */
  readonly outcome: string;
  /** The item counts in the order of {@link ITEM_NAMES}, if the run has them. */
  readonly itemCounts: readonly string[] | null;
}

/**
 * The collection runs of the dataset `base` as the page shows them, newest
 * first (tools/seed/golden/README.md "Collection runs").
 *
 * @remarks
 * The item counts are counted by hand from the rows of
 * tools/seed/golden/base.ts, as data-model.md `collection_run.item_counts`
 * defines them. The manual run is the first run of the dataset: it has every
 * deployment made before it started and the 18 scenarios of the report it
 * read. It started before the last two changes, #132 and #133 with together 3
 * review rounds and 2 findings, were merged. The latest run has every change
 * and incident again, but only `deploy-73`, the one deployment since the
 * manual run, and no scenario, because it read no newer report.
 *
 * @param loadTime - The load time of the dataset, at which its latest run
 * finished.
 * @returns The three runs of the dataset.
 */
function seededRuns(loadTime: Date): readonly RunOnPage[] {
  const loadDay = Date.UTC(
    loadTime.getUTCFullYear(),
    loadTime.getUTCMonth(),
    loadTime.getUTCDate(),
  );
  /** A time of the day before the load day. */
  const dayBefore = (hour: number, minute: number): string =>
    runTime(loadDay + ((hour - 24) * 60 + minute) * MINUTE_MS);

  return [
    {
      started: runTime(loadTime.getTime() - 2 * MINUTE_MS),
      finished: runTime(loadTime.getTime()),
      trigger: 'Scheduled',
      outcome: 'Succeeded',
      itemCounts: ['33', '36', '30', '1', '10', '0'],
    },
    {
      started: dayBefore(12, 0),
      finished: dayBefore(12, 10),
      trigger: 'Scheduled',
      outcome:
        'Failed CollectionTimeoutError: the run did not finish within 10 minutes',
      itemCounts: null,
    },
    {
      started: dayBefore(6, 0),
      finished: dayBefore(6, 3),
      trigger: 'Manual',
      outcome: 'Succeeded',
      itemCounts: ['31', '33', '28', '22', '10', '18'],
    },
  ];
}

/**
 * Gives the browser the session cookie of a signed-in maintainer.
 *
 * @remarks
 * Nobody can sign in through GitHub in a test, so the test signs the session
 * itself, with the session secret of the test environment (research.md R1 and
 * R19).
 *
 * @param context - The browser context of the test.
 */
async function signIn(context: BrowserContext): Promise<void> {
  // The variable is a list of IDs, separated by commas; one of them signs in.
  const [maintainerId] = SIGN_IN_ENV.MAINTAINER_GITHUB_USER_IDS.split(',');
  const token = await new SignJWT()
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(maintainerId.trim())
    .setIssuedAt()
    .setExpirationTime('30m')
    .sign(new TextEncoder().encode(SIGN_IN_ENV.SESSION_SECRET));
  await context.addCookies([
    {
      name: '__Host-session',
      value: token,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ]);
}

// The tests change nothing that another test reads: the page asks for the
// session and, only with a session, for the runs. Neither request writes an
// audit record (contracts/dashboard-api.md), and no test presses the button.
test.describe('the maintainer page', () => {
  test('offers only the sign-in without a session', async ({ page }) => {
    await page.goto('/admin');

    // The test does not follow the link, because it leads to GitHub.
    const signInLink = page.getByRole('link', { name: 'Sign in with GitHub' });
    await expect(signInLink).toBeVisible();
    await expect(signInLink).toHaveAttribute('href', '/api/auth/login');

    // The answer about the session has arrived by now, so the page would show
    // the parts for the maintainer at this point.
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('region')).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('shows the refresh button and the seeded collection runs with a session', async ({
    page,
    context,
  }) => {
    await signIn(context);
    await page.goto('/admin');

    await expect(
      page
        .getByRole('region', { name: 'Manual refresh', exact: true })
        .getByRole('button', { name: 'Refresh the data', exact: true }),
      'the button of a signed-in maintainer (a reused API needs the SESSION_SECRET of .env.example)',
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Sign in with GitHub' }),
    ).toHaveCount(0);

    const table = page
      .getByRole('region', { name: 'Recent collection runs', exact: true })
      .getByRole('table');
    await expect(table.getByRole('columnheader')).toHaveText([
      'Started',
      'Finished',
      'Trigger',
      'Outcome',
      'Item counts',
    ]);
    const rows = table.locator('tbody').getByRole('row');
    await expect(rows).toHaveCount(3);

    // The latest run of `base` finished at the load time, and the other times
    // depend on its day (tools/seed/golden/README.md "Anchoring"). The global
    // setup measured the period of the load, so the expected times do not rely
    // on what the API reports.
    const loadTime = new Date(
      (await rows
        .first()
        .getByRole('cell')
        .first()
        .locator('time')
        .getAttribute('datetime')) ?? '',
    );
    const load = baseLoadPeriod();
    expect(loadTime.getTime()).toBeGreaterThanOrEqual(load.from.getTime());
    expect(loadTime.getTime()).toBeLessThanOrEqual(load.to.getTime());

    for (const [index, run] of seededRuns(loadTime).entries()) {
      const row = rows.nth(index);
      await expect(row.getByRole('rowheader')).toHaveText(run.started);
      const [finished, trigger, outcome, itemCounts] = await row
        .getByRole('cell')
        .all();
      await expect(finished).toHaveText(run.finished);
      await expect(trigger).toHaveText(run.trigger);
      await expect(outcome).toHaveText(run.outcome);
      if (run.itemCounts === null) {
        await expect(itemCounts).toHaveText('Not recorded');
      } else {
        await expect(itemCounts.getByRole('term')).toHaveText(ITEM_NAMES);
        await expect(itemCounts.getByRole('definition')).toHaveText([
          ...run.itemCounts,
        ]);
      }
    }
  });
});
