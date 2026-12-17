import type { Metric } from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts/without-zod';
import type { MetricDefinition } from '../definition';
import type { AcceptanceScenarioFact, Facts } from '../facts';
import { headline } from '../windows';

/**
 * The published definition of scenario coverage (FR-006, FR-013).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/spec.md, FR-003, FR-013 and the "Scenario
 * coverage" assumption; research.md R3; data-model.md "Metric inputs";
 * contracts/traceability-report.md.
 */
export const scenarioCoverageDefinition = {
  name: 'Scenario coverage',
  calculation:
    'Number of acceptance scenarios covered by at least one automated test divided by the number of acceptance scenarios in the specs on the main branch. A scenario is covered if a test whose full name contains its ID, for example 001/US1-AS3, passed on the main branch.',
  countedEvents:
    'Every acceptance scenario in the specs of the main branch at the commit of the snapshot. Only passed tests cover a scenario; a skipped, pending, or failed test covers nothing.',
  attribution: {
    basis: 'snapshot',
    rule: 'Not windowed: a snapshot of the main branch from the traceability report of the latest successful CI run on main. It has no trend.',
  },
  limitations: [
    'The value describes the main branch at the commit and time of the snapshot, not the selected window. It is the same for every window and has no trend.',
    'If the latest successful CI run on main has no readable traceability report, the last snapshot that was read is kept, so the value can describe an older commit.',
    'A test covers a scenario because its name contains the scenario ID. The metric does not check that the test proves the scenario.',
  ],
  minSampleSize: MIN_SAMPLE_SIZE,
  origin: 'project_specific',
} as const satisfies MetricDefinition;

/**
 * Scenario coverage as the dashboard response carries it: the metric, the
 * commit and time of its snapshot, and the uncovered scenarios
 * (contracts/dashboard-api.md, `traceability.scenarioCoverage`).
 */
export type ScenarioCoverageMetric = Metric & {
  /** The commit and time the snapshot describes; `null` before the first report. */
  readonly snapshot: {
    /** The commit of main the report describes. */
    readonly commitSha: string;
    /** The creation time of the report, ISO 8601 in UTC. */
    readonly generatedAt: string;
  } | null;
  /** The IDs of the scenarios that no passed test covers, in character code order. */
  readonly uncoveredScenarioIds: readonly string[];
};

/**
 * Scenario coverage: the share of the acceptance scenarios of the snapshot
 * that at least one passed test covers (FR-013).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/research.md R3 and data-model.md "Metric
 * inputs". The metric is a snapshot of main: it takes no window and its trend
 * is always `null` (FR-003). The sample is every scenario of the snapshot; a
 * scenario is covered if its list of covering tests is not empty, because the
 * collector stores only passed tests there. The value is a ratio from 0 to 1
 * and follows the status rule; `snapshot` and `uncoveredScenarioIds` are given
 * for every status.
 *
 * @param facts - The acceptance scenarios and the snapshot they belong to.
 * @returns The metric with its snapshot and the uncovered scenario IDs.
 */
export function scenarioCoverage(
  facts: Pick<Facts, 'acceptanceScenarios' | 'traceabilitySnapshot'>,
): ScenarioCoverageMetric {
  const scenarios = facts.acceptanceScenarios;
  const isCovered = (scenario: AcceptanceScenarioFact) =>
    scenario.coveringTests.length > 0;
  const snapshot = facts.traceabilitySnapshot;
  return {
    ...headline(
      scenarios.length,
      () => scenarios.filter(isCovered).length / scenarios.length,
    ),
    unit: 'ratio',
    sampleSize: scenarios.length,
    sampleOf: 'scenarios',
    attribution: scenarioCoverageDefinition.attribution.basis,
    trend: null,
    snapshot:
      snapshot === null
        ? null
        : {
            commitSha: snapshot.commitSha,
            generatedAt: snapshot.generatedAt.toISOString(),
          },
    // The default sort compares UTF-16 code units: the character code order
    // of the traceability report, whatever order the facts come in.
    uncoveredScenarioIds: scenarios
      .filter((scenario) => !isCovered(scenario))
      .map((scenario) => scenario.scenarioId)
      .sort(),
  };
}
