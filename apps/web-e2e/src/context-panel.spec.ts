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
  readonly openIncidents: number;
  /** The delivery warnings in the order of the response; empty for none. */
  readonly warnings: readonly ExpectedWarning[];
  /**
   * The codes of the warnings about AI review results and the traceability
   * report, which follow the delivery warnings. Only their presence and
   * order are checked here: T063 adds their texts to the panel and to this
   * test.
   */
  readonly laterWarningCodes: readonly DataQualityCode[];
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

/** The codes of the two warnings about the traceability report of `base`. */
const TRACEABILITY_WARNING_CODES: readonly DataQualityCode[] = [
  'traceability_report_unavailable',
  'unknown_scenario_id_in_tests',
];

/**
 * The context panel of `base` in each window, written by hand from
 * tools/seed/golden/README.md.
 *
 * @remarks
 * #132 and #133 await deployment and #148 is the open incident in every
 * window, because these values describe the moment of the data. The bot
 * changes follow the window: #117 (day -25) in 30 days, #108 (day -51) and
 * #117 in 90 days, none in 7 days. The delivery warnings follow the window as
 * well, and so does `ai_review_result_unreadable`: #116 (merged on day -25)
 * and #122 (day -16) have an unreadable AI review result. The two warnings
 * about the traceability report describe the snapshot and are in every
 * window (README.md, "Scenario snapshot").
 */
const EXPECTED_CONTEXT: Readonly<Record<WindowDays, ExpectedContext>> = {
  7: {
    awaitingDeployment: '#132, #133',
    awaitingDeploymentCount: 2,
    botChangesExcluded: 0,
    openIncidents: 1,
    warnings: [],
    laterWarningCodes: TRACEABILITY_WARNING_CODES,
  },
  30: {
    awaitingDeployment: '#132, #133',
    awaitingDeploymentCount: 2,
    botChangesExcluded: 1,
    openIncidents: 1,
    warnings: DELIVERY_WARNINGS,
    laterWarningCodes: [
      'ai_review_result_unreadable',
      ...TRACEABILITY_WARNING_CODES,
    ],
  },
  90: {
    awaitingDeployment: '#132, #133',
    awaitingDeploymentCount: 2,
    botChangesExcluded: 2,
    openIncidents: 1,
    warnings: DELIVERY_WARNINGS,
    laterWarningCodes: [
      'ai_review_result_unreadable',
      ...TRACEABILITY_WARNING_CODES,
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
    await expect(value('openIncidents')).toHaveText(
      `${expected.openIncidents}`,
    );

    const warnings = panel.locator('.context-panel__warning');
    const codes = [
      ...expected.warnings.map((warning) => warning.code),
      ...expected.laterWarningCodes,
    ];
    await expect(warnings).toHaveCount(codes.length);
    for (const [index, code] of codes.entries()) {
      await expect(warnings.nth(index), code).toHaveAttribute(
        'data-warning',
        code,
      );
    }
    for (const [index, warning] of expected.warnings.entries()) {
      const item = warnings.nth(index);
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
