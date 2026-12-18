import { expect, test } from '@playwright/test';
import type { DataQualityCode, WindowDays } from '@ai-native-sdlc/contracts';

/** A data-quality warning as the context panel shows it. */
interface ExpectedWarning {
  readonly code: DataQualityCode;
  /** The text before the count, written by hand rather than imported from the page. */
  readonly text: string;
  readonly count: number;
  /** The references as the panel lists them, oldest first. */
  readonly refs: string;
}

/** What the context panel shows for `base` in one window. */
interface ExpectedContext {
  /** The changes awaiting deployment, as the panel lists them. */
  readonly awaitingDeployment: string;
  readonly awaitingDeploymentCount: number;
  readonly botChangesExcluded: number;
  readonly changesWithoutAiReview: number;
  readonly changesWithIncompleteAiReviewData: number;
  readonly openIncidents: number;
  /** The warnings in the order of the response; empty for none. */
  readonly warnings: readonly ExpectedWarning[];
}

/**
 * The five delivery warnings of `base`, each with one item.
 *
 * @remarks
 * Written by hand from tools/seed/golden/README.md, "Deployments and
 * incidents", with the days of the rows in `base.ts`: `deploy-62` (day -24), `deploy-66` (day -15), `deploy-67`
 * (day -12), #149 (opened on day -16), and #150 (opened on day -9). All of
 * them are in the 30- and 90-day windows and none in the 7-day window.
 */
const DELIVERY_WARNINGS: readonly ExpectedWarning[] = [
  {
    code: 'deployment_record_missing',
    text: 'Deployments without a deployment record, left out of deployment rework rate',
    count: 1,
    refs: 'deploy-62',
  },
  {
    code: 'deployment_record_invalid',
    text: 'Deployments with an invalid deployment record, left out of deployment rework rate',
    count: 1,
    refs: 'deploy-66',
  },
  {
    code: 'unplanned_deployment_not_incident',
    text: 'Unplanned deployments that name an issue that is not an incident, left out of deployment rework rate',
    count: 1,
    refs: 'deploy-67',
  },
  {
    code: 'incident_missing_deployment',
    text: 'Incidents that name no deployment, left out of change fail rate and failed deployment recovery time',
    count: 1,
    refs: '#149',
  },
  {
    code: 'incident_unknown_deployment',
    text: 'Incidents that name an unknown deployment, left out of change fail rate and failed deployment recovery time',
    count: 1,
    refs: '#150',
  },
];

/**
 * The warning about the unreadable AI review results of `base`.
 *
 * @remarks
 * #116 (merged on day -25, its second round `missing`) and #122 (day -16,
 * its only round `invalid`), oldest first: in the 30- and 90-day windows,
 * not in the 7-day window (README.md, "Review rounds and findings").
 */
const AI_REVIEW_WARNING: ExpectedWarning = {
  code: 'ai_review_result_unreadable',
  text: 'Changes with a missing or unreadable AI review result, left out of AI review findings per reviewed change',
  count: 2,
  refs: '#116, #122',
};

/**
 * The two warnings about the traceability report of `base`.
 *
 * @remarks
 * The snapshot describes the merge commit of #130, whose SHA starts with
 * `130a000` in `base.ts`, and its unknown scenario ID is `001/US2-AS9`
 * (README.md, "Scenario snapshot").
 */
const TRACEABILITY_WARNINGS: readonly ExpectedWarning[] = [
  {
    code: 'traceability_report_unavailable',
    text: 'No readable traceability report for the latest CI run on main, scenario coverage shows the snapshot of an older commit',
    count: 1,
    refs: '130a000',
  },
  {
    code: 'unknown_scenario_id_in_tests',
    text: 'Scenario IDs in test names that match no acceptance scenario, not counted in scenario coverage',
    count: 1,
    refs: '001/US2-AS9',
  },
];

/**
 * The context panel of `base` in each window, written by hand from
 * tools/seed/golden/README.md.
 *
 * @remarks
 * #132 and #133 await deployment and #148 is the open incident in every
 * window, because these values describe the moment of the data. The bot
 * changes follow the window: #117 (day -25) in 30 days, #108 (day -51) and
 * #117 in 90 days, none in 7 days. The changes without an AI review follow the
 * window too: #124 (day -11) in 30 days, #103 (day -86), #110 (day -39), and
 * #124 in 90 days, none in 7 days; #101 (day -97) is in no window. So do the
 * changes with incomplete AI review data, #116 and #122, and the delivery
 * warnings and `ai_review_result_unreadable`. The two warnings about the
 * traceability report describe the snapshot and are in every window
 * (README.md, "Scenario snapshot").
 */
const EXPECTED_CONTEXT: Readonly<Record<WindowDays, ExpectedContext>> = {
  7: {
    awaitingDeployment: '#132, #133',
    awaitingDeploymentCount: 2,
    botChangesExcluded: 0,
    changesWithoutAiReview: 0,
    changesWithIncompleteAiReviewData: 0,
    openIncidents: 1,
    warnings: TRACEABILITY_WARNINGS,
  },
  30: {
    awaitingDeployment: '#132, #133',
    awaitingDeploymentCount: 2,
    botChangesExcluded: 1,
    changesWithoutAiReview: 1,
    changesWithIncompleteAiReviewData: 2,
    openIncidents: 1,
    warnings: [
      ...DELIVERY_WARNINGS,
      AI_REVIEW_WARNING,
      ...TRACEABILITY_WARNINGS,
    ],
  },
  90: {
    awaitingDeployment: '#132, #133',
    awaitingDeploymentCount: 2,
    botChangesExcluded: 2,
    changesWithoutAiReview: 3,
    changesWithIncompleteAiReviewData: 2,
    openIncidents: 1,
    warnings: [
      ...DELIVERY_WARNINGS,
      AI_REVIEW_WARNING,
      ...TRACEABILITY_WARNINGS,
    ],
  },
};

// No acceptance scenario of spec 001 describes the context panel, so the
// titles name no scenario ID. The test covers quickstart.md V1, step 6.
for (const days of [30, 7, 90] as const) {
  test(`shows the context panel of the golden dataset for ${days} days`, async ({
    page,
  }) => {
    const expected = EXPECTED_CONTEXT[days];

    await page.goto(`/?window=${days}`);
    await expect(
      page.getByRole('radio', { name: `${days} days` }),
    ).toBeChecked();

    const panel = page.getByRole('region', { name: 'Context' });
    const value = (key: string) => panel.locator(`[data-context="${key}"] dd`);
    await expect(
      panel.locator('[data-context="awaitingDeployment"] dt'),
    ).toHaveText(
      `Changes awaiting deployment (${expected.awaitingDeploymentCount})`,
    );
    await expect(value('awaitingDeployment')).toHaveText(
      expected.awaitingDeployment,
    );
    await expect(value('botChangesExcluded')).toHaveText(
      `${expected.botChangesExcluded}`,
    );
    await expect(value('changesWithoutAiReview')).toHaveText(
      `${expected.changesWithoutAiReview}`,
    );
    await expect(value('changesWithIncompleteAiReviewData')).toHaveText(
      `${expected.changesWithIncompleteAiReviewData}`,
    );
    await expect(value('openIncidents')).toHaveText(
      `${expected.openIncidents}`,
    );

    const warnings = panel.locator('.context-panel__warning');
    await expect(warnings).toHaveCount(expected.warnings.length);
    for (const [index, warning] of expected.warnings.entries()) {
      const item = warnings.nth(index);
      await expect(item, warning.code).toHaveAttribute(
        'data-warning',
        warning.code,
      );
      await expect(
        item.locator('.context-panel__warning-text'),
        warning.code,
      ).toHaveText(`${warning.text}: ${warning.count}`);
      await expect(
        item.locator('.context-panel__refs'),
        warning.code,
      ).toHaveText(warning.refs);
    }
  });
}
