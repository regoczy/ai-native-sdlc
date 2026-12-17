import type { Comparison, WindowDays } from '@ai-native-sdlc/contracts';
import { computeDashboard } from '@ai-native-sdlc/metrics';
import { describe, expect, it } from 'vitest';
import { buildBaseDataset, startOfUtcDay, type GoldenDataset } from './base';
import { asOfOf, dayOffsetFrom, expectMetric } from './expect-metric';
import {
  EXPECTED_AI_WORKFLOW,
  EXPECTED_MIXED_COMPARISON,
  EXPECTED_SCENARIO_COVERAGE,
  EXPECTED_SPEC_REFERENCE_SHARE,
  type ExpectedComparison,
} from './expected-ai-workflow';
import { EXPECTED_TREND_BUCKETS } from './expected-delivery';
import { buildMixedDataset, buildStaleDataset } from './variants';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const LOAD_TIME = new Date('2026-12-14T09:30:00.000Z');
const WINDOWS: readonly WindowDays[] = [7, 30, 90];

/**
 * Checks the AI workflow and traceability metrics of a dataset in every
 * window: the headline, every trend bucket, and the details of each metric.
 *
 * @param data - The dataset.
 * @param asOf - The completion time of its last successful collection run.
 */
function expectAiWorkflowAndTraceability(
  data: GoldenDataset,
  asOf: Date,
): void {
  const dayOffset = dayOffsetFrom(asOf);
  for (const days of WINDOWS) {
    const { aiWorkflow, traceability } = computeDashboard(data, asOf, days);
    const expected = EXPECTED_AI_WORKFLOW[days];
    const shape = EXPECTED_TREND_BUCKETS[days];
    for (const name of Object.keys(expected) as (keyof typeof expected)[]) {
      expectMetric(aiWorkflow[name], expected[name], shape, false, dayOffset);
    }
    expect(aiWorkflow.aiAssistedShare.count).toBe(
      expected.aiAssistedShare.count,
    );
    expect(aiWorkflow.aiReviewFindings.bySeverity).toEqual(
      expected.aiReviewFindings.bySeverity,
    );
    expect(aiWorkflow.reviewFixRounds.max).toBe(expected.reviewFixRounds.max);
    expect(aiWorkflow.aiReviewEscapeRate.findingCount).toBe(
      expected.aiReviewEscapeRate.findingCount,
    );
    expect(aiWorkflow.followUpFixRate.underObservation).toEqual(
      expected.followUpFixRate.underObservation,
    );

    expectMetric(
      traceability.specReferenceShare,
      EXPECTED_SPEC_REFERENCE_SHARE[days],
      shape,
      false,
      dayOffset,
    );
    const coverage = traceability.scenarioCoverage;
    const want = EXPECTED_SCENARIO_COVERAGE;
    const [hours, minutes] = want.snapshot.generatedTime.split(':').map(Number);
    expect(coverage.status).toBe(want.status);
    expect(coverage.value).toBeCloseTo(want.value, 10);
    expect(coverage.sampleSize).toBe(want.sampleSize);
    expect(coverage.trend).toBeNull();
    expect(coverage.snapshot).toEqual({
      commitSha: want.snapshot.commitSha,
      generatedAt: new Date(
        startOfUtcDay(asOf).getTime() +
          want.snapshot.generatedDay * DAY_MS +
          hours * HOUR_MS +
          minutes * 60_000,
      ).toISOString(),
    });
    expect(coverage.uncoveredScenarioIds).toEqual(want.uncoveredScenarioIds);
  }
}

/**
 * Checks a calculated comparison against its hand-calculated values.
 *
 * @param actual - The comparison as `libs/metrics` calculates it.
 * @param expected - The hand-calculated values.
 */
function expectComparison(
  actual: Comparison,
  expected: ExpectedComparison,
): void {
  if (expected.status === 'no_comparison_group') {
    expect(actual).toEqual(
      expect.objectContaining({
        status: 'no_comparison_group',
        sampleSizes: expected.sampleSizes,
      }),
    );
    return;
  }
  expect(actual.status).toBe('available');
  if (actual.status !== 'available') {
    return;
  }
  for (const group of ['aiAssisted', 'other'] as const) {
    expect(actual[group].sampleSize, group).toBe(expected[group].sampleSize);
    expect(actual[group].value, group).toBeCloseTo(expected[group].value, 10);
  }
}

describe('EXPECTED_AI_WORKFLOW, EXPECTED_SPEC_REFERENCE_SHARE, and EXPECTED_SCENARIO_COVERAGE (SC-002)', () => {
  it.each([
    '2026-12-14T00:01:00.000Z',
    LOAD_TIME.toISOString(),
    '2026-12-14T23:59:00.000Z',
  ])(
    'equal what libs/metrics calculates from base loaded at %s',
    (loadTime) => {
      const data = buildBaseDataset(new Date(loadTime));
      expectAiWorkflowAndTraceability(data, asOfOf(data));
    },
  );

  it('equal what libs/metrics calculates from the variant stale at its own asOf', () => {
    const data = buildStaleDataset(LOAD_TIME);
    expectAiWorkflowAndTraceability(data, asOfOf(data));
  });
});

describe('EXPECTED_MIXED_COMPARISON (SC-002)', () => {
  it.each(WINDOWS)(
    'equals what libs/metrics calculates from the variant mixed in the %i-day window',
    (days) => {
      const data = buildMixedDataset(LOAD_TIME);
      const { comparison } = computeDashboard(data, asOfOf(data), days);
      expectComparison(
        comparison.changeLeadTime,
        EXPECTED_MIXED_COMPARISON[days].changeLeadTime,
      );
      expectComparison(
        comparison.followUpFixRate,
        EXPECTED_MIXED_COMPARISON[days].followUpFixRate,
      );
    },
  );
});
