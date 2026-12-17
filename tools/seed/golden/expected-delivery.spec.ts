import type { Delivery, WindowDays } from '@ai-native-sdlc/contracts';
import { computeDashboard } from '@ai-native-sdlc/metrics';
import { describe, it } from 'vitest';
import { buildBaseDataset, type GoldenDataset } from './base';
import { asOfOf, dayOffsetFrom, expectMetric } from './expect-metric';
import { EXPECTED_DELIVERY, EXPECTED_TREND_BUCKETS } from './expected-delivery';
import { buildMixedDataset, buildStaleDataset } from './variants';

const LOAD_TIME = new Date('2026-12-14T09:30:00.000Z');
const WINDOWS: readonly WindowDays[] = [7, 30, 90];
const METRICS: readonly (keyof Delivery)[] = [
  'changeLeadTime',
  'deploymentFrequency',
  'failedDeploymentRecoveryTime',
  'changeFailRate',
  'deploymentReworkRate',
];

/**
 * Checks every delivery metric of a dataset in every window.
 *
 * @param data - The dataset.
 * @param asOf - The completion time of its last successful collection run.
 */
function expectDelivery(data: GoldenDataset, asOf: Date): void {
  const dayOffset = dayOffsetFrom(asOf);
  for (const days of WINDOWS) {
    const { delivery } = computeDashboard(data, asOf, days);
    for (const name of METRICS) {
      expectMetric(
        delivery[name],
        EXPECTED_DELIVERY[days][name],
        EXPECTED_TREND_BUCKETS[days],
        name === 'deploymentFrequency',
        dayOffset,
      );
    }
  }
}

describe('EXPECTED_DELIVERY (SC-002)', () => {
  it.each([
    '2026-12-14T00:01:00.000Z',
    LOAD_TIME.toISOString(),
    '2026-12-14T23:59:00.000Z',
  ])(
    'equals what libs/metrics calculates from base loaded at %s',
    (loadTime) => {
      const data = buildBaseDataset(new Date(loadTime));
      expectDelivery(data, asOfOf(data));
    },
  );

  it('equals what libs/metrics calculates from the variant mixed', () => {
    const data = buildMixedDataset(LOAD_TIME);
    expectDelivery(data, asOfOf(data));
  });

  it('equals what libs/metrics calculates from the variant stale at its own asOf', () => {
    const data = buildStaleDataset(LOAD_TIME);
    expectDelivery(data, asOfOf(data));
  });
});
