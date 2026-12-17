import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type {
  AcceptanceScenarioFact,
  TraceabilitySnapshotFact,
} from '../facts';
import {
  scenarioCoverage,
  scenarioCoverageDefinition,
} from './scenario-coverage';

/** An acceptance scenario of spec 001 with the given covering tests. */
function scenario(
  scenarioId: string,
  coveringTests: readonly string[],
): AcceptanceScenarioFact {
  return { scenarioId, specId: scenarioId.slice(0, 3), coveringTests };
}

/** The snapshot of the example report of contracts/traceability-report.md. */
const traceabilitySnapshot: TraceabilitySnapshotFact = {
  commitSha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
  generatedAt: new Date('2026-12-29T13:52:40Z'),
  unknownScenarioIds: ['001/US7-AS1'],
  reportAvailable: true,
};

/**
 * Eight scenarios of the snapshot, six of them covered.
 *
 * @remarks
 * Deliberately not in the order of the report, to show that the uncovered IDs
 * are sorted by the calculation.
 */
const acceptanceScenarios = [
  scenario('001/US2-AS1', []),
  scenario('001/US1-AS1', [
    'dashboard > 001/US1-AS1 shows the five delivery metrics with sample sizes',
  ]),
  scenario('001/US1-AS2', ['window > 001/US1-AS2 switches the window']),
  scenario('001/US10-AS1', []),
  scenario('001/US1-AS3', [
    'context > 001/US1-AS3 counts the bot changes',
    'e2e > 001/US1-AS3 shows the bot count',
  ]),
  scenario('001/US2-AS2', ['ai > 001/US2-AS2 shows the findings']),
  scenario('002/US1-AS1', ['other spec > 002/US1-AS1 is covered']),
  scenario('001/US3-AS1', ['incidents > 001/US3-AS1 links the incident']),
];

describe('scenarioCoverage (FR-013)', () => {
  it('gives the covered scenarios of the snapshot as a share of all its scenarios, without a trend', () => {
    const metric = scenarioCoverage({
      acceptanceScenarios,
      traceabilitySnapshot,
    });

    // 8 scenarios; covered: US1-AS1, US1-AS2, US1-AS3, US2-AS2, 002/US1-AS1, US3-AS1. 6 / 8.
    expect(metric).toEqual({
      status: 'ok',
      value: 0.75,
      unit: 'ratio',
      sampleSize: 8,
      sampleOf: 'scenarios',
      attribution: 'snapshot',
      trend: null,
      snapshot: {
        commitSha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
        generatedAt: '2026-12-29T13:52:40.000Z',
      },
      uncoveredScenarioIds: ['001/US10-AS1', '001/US2-AS1'],
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('counts a scenario with several covering tests once', () => {
    const metric = scenarioCoverage({
      acceptanceScenarios: [
        acceptanceScenarios[0],
        acceptanceScenarios[4],
        acceptanceScenarios[3],
        acceptanceScenarios[1],
        acceptanceScenarios[2],
      ],
      traceabilitySnapshot,
    });

    // US1-AS3 has two tests and counts as one scenario: 3 / 5, not 4 / 5.
    expect(metric).toMatchObject({ status: 'ok', value: 0.6, sampleSize: 5 });
  });

  it('gives the uncovered scenario IDs in character code order', () => {
    const metric = scenarioCoverage({
      acceptanceScenarios: [
        scenario('002/US1-AS1', []),
        scenario('001/US2-AS1', []),
        scenario('001/US10-AS2', []),
        scenario('001/US10-AS1', []),
      ],
      traceabilitySnapshot,
    });

    expect(metric.uncoveredScenarioIds).toEqual([
      '001/US10-AS1',
      '001/US10-AS2',
      '001/US2-AS1',
      '002/US1-AS1',
    ]);
  });

  it('gives 0, not no data, when no scenario is covered', () => {
    const metric = scenarioCoverage({
      acceptanceScenarios: acceptanceScenarios.map((item) =>
        scenario(item.scenarioId, []),
      ),
      traceabilitySnapshot,
    });

    expect(metric).toMatchObject({ status: 'ok', value: 0, sampleSize: 8 });
    expect(metric.uncoveredScenarioIds).toHaveLength(8);
  });

  it('gives 1 and no uncovered scenario when every scenario is covered', () => {
    const covered = acceptanceScenarios.filter(
      (item) => item.coveringTests.length > 0,
    );
    const metric = scenarioCoverage({
      acceptanceScenarios: covered,
      traceabilitySnapshot,
    });

    expect(metric).toMatchObject({ status: 'ok', value: 1, sampleSize: 6 });
    expect(metric.uncoveredScenarioIds).toEqual([]);
  });

  it('has insufficient data with 1 to 4 scenarios, and still names the uncovered ones', () => {
    const metric = scenarioCoverage({
      acceptanceScenarios: acceptanceScenarios.slice(0, 4),
      traceabilitySnapshot,
    });

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 4,
      trend: null,
      uncoveredScenarioIds: ['001/US10-AS1', '001/US2-AS1'],
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has no data and no snapshot before the first traceability report', () => {
    const metric = scenarioCoverage({
      acceptanceScenarios: [],
      traceabilitySnapshot: null,
    });

    expect(metric).toEqual({
      status: 'no_data',
      value: null,
      unit: 'ratio',
      sampleSize: 0,
      sampleOf: 'scenarios',
      attribution: 'snapshot',
      trend: null,
      snapshot: null,
      uncoveredScenarioIds: [],
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('keeps the stored snapshot when the latest report was unavailable', () => {
    const metric = scenarioCoverage({
      acceptanceScenarios,
      traceabilitySnapshot: { ...traceabilitySnapshot, reportAvailable: false },
    });

    // The value and the snapshot describe the last report that was read.
    expect(metric).toMatchObject({
      value: 0.75,
      snapshot: {
        commitSha: '3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901',
        generatedAt: '2026-12-29T13:52:40.000Z',
      },
    });
  });
});

describe('scenarioCoverageDefinition (FR-006, FR-013)', () => {
  it('is a project-specific snapshot metric', () => {
    const definition: MetricDefinition = scenarioCoverageDefinition;

    expect(definition.origin).toBe('project_specific');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution.basis).toBe('snapshot');
  });

  it('states that only passed tests cover a scenario', () => {
    expect(scenarioCoverageDefinition.countedEvents).toContain(
      'Only passed tests cover a scenario; a skipped, pending, or failed test covers nothing.',
    );
  });
});
