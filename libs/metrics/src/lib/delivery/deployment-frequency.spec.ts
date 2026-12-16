import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type { DeploymentFact } from '../facts';
import { windowEndingAt } from '../windows';
import {
  deploymentFrequency,
  deploymentFrequencyDefinition,
} from './deployment-frequency';

const asOf = new Date('2026-12-29T14:03:11Z');

/** The 7-day window: 2026-12-23 00:00 UTC to `asOf`, one bucket per day. */
const week = windowEndingAt(asOf, 7);

/** A planned deployment with a valid record. */
function planned(runNumber: number, deployedAt: string): DeploymentFact {
  return {
    runNumber,
    sha: `sha-${runNumber}`,
    deployedAt: new Date(deployedAt),
    recordStatus: 'valid',
    type: 'planned',
    resolvesIncidentNumber: null,
  };
}

/** An unplanned deployment with a valid record. */
function unplanned(runNumber: number, deployedAt: string): DeploymentFact {
  return {
    runNumber,
    sha: `sha-${runNumber}`,
    deployedAt: new Date(deployedAt),
    recordStatus: 'valid',
    type: 'unplanned',
    resolvesIncidentNumber: 7,
  };
}

/** A deployment whose record is missing or invalid. */
function withoutRecord(
  runNumber: number,
  deployedAt: string,
  recordStatus: 'missing' | 'invalid',
): DeploymentFact {
  return {
    runNumber,
    sha: `sha-${runNumber}`,
    deployedAt: new Date(deployedAt),
    recordStatus,
    type: null,
    resolvesIncidentNumber: null,
  };
}

const inWindow = [
  planned(2, '2026-12-23T00:00:00Z'), // the start of the window
  planned(3, '2026-12-24T10:00:00Z'),
  unplanned(4, '2026-12-24T18:00:00Z'),
  withoutRecord(5, '2026-12-26T12:00:00Z', 'missing'),
  withoutRecord(6, '2026-12-27T08:00:00Z', 'invalid'),
  planned(7, '2026-12-29T14:03:11Z'), // exactly asOf
];

const outsideWindow = [
  planned(1, '2026-12-22T23:59:59Z'), // the day before the window
  planned(8, '2026-12-29T15:00:00Z'), // after asOf
];

const deployments = [...outsideWindow, ...inWindow];

describe('deploymentFrequency (FR-001, FR-004)', () => {
  it('gives the deployments per week of every deployment in the window, whatever its record', () => {
    const metric = deploymentFrequency({ deployments }, week);

    // 6 deployments × 7 ÷ 7 days.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 6,
      unit: 'per_week',
      sampleSize: 6,
      sampleOf: 'deployments',
      attribution: 'deployment_time',
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('divides by the days of the 30-day window', () => {
    const metric = deploymentFrequency(
      { deployments },
      windowEndingAt(asOf, 30),
    );

    // Deployment 1 is in this window too: 7 deployments × 7 ÷ 30 days = 49/30.
    expect(metric.value).toBeCloseTo(49 / 30, 10);
    expect(metric.sampleSize).toBe(7);
  });

  it('puts the count of deployments into each daily bucket, 0 included, never lowSample', () => {
    const metric = deploymentFrequency({ deployments }, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 1),
      bucket('2026-12-24', 2),
      bucket('2026-12-25', 0),
      bucket('2026-12-26', 1),
      bucket('2026-12-27', 1),
      bucket('2026-12-28', 0),
      { ...bucket('2026-12-29', 1), partial: true },
    ]);
  });

  it('counts the deployments in weekly buckets in the 90-day window', () => {
    const metric = deploymentFrequency(
      { deployments },
      windowEndingAt(asOf, 90),
    );

    // Deployment 1 is in this window too: 7 deployments × 7 ÷ 90 days = 49/90.
    expect(metric.value).toBeCloseTo(49 / 90, 10);
    expect(metric.sampleSize).toBe(7);
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29 and holds all six;
    // deployment 1 falls into the bucket before it.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 6,
      sampleSize: 6,
      lowSample: false,
      partial: true,
    });
    expect(metric.trend?.at(-2)).toMatchObject({
      from: '2026-12-16',
      to: '2026-12-22',
      value: 1,
      sampleSize: 1,
      lowSample: false,
    });
  });

  it('has no data when no deployment is in the window, and its buckets are 0', () => {
    const metric = deploymentFrequency({ deployments: outsideWindow }, week);

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
    });
    expect(
      metric.trend?.every(
        (item) => item.value === 0 && item.lowSample === false,
      ),
    ).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and keeps the bucket counts', () => {
    const metric = deploymentFrequency(
      { deployments: inWindow.slice(0, 4) },
      week,
    );

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 4,
    });
    expect(metric.trend?.[1]).toEqual(bucket('2026-12-24', 2));
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1', () => {
    const metric = deploymentFrequency({ deployments: [inWindow[5]] }, week);

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 1,
    });
  });
});

describe('deploymentFrequencyDefinition (FR-006)', () => {
  it('is a DORA metric attributed by the deployment time', () => {
    const definition: MetricDefinition = deploymentFrequencyDefinition;

    expect(definition.origin).toBe('dora');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'deployment_time',
      rule: 'Time of the deployment',
    });
  });

  it('counts deployments without a valid record', () => {
    expect(deploymentFrequencyDefinition.countedEvents).toMatch(
      /missing or invalid/,
    );
  });
});

/** A daily trend bucket that is not partial, holding a count of deployments. */
function bucket(day: string, count: number) {
  return {
    from: day,
    to: day,
    value: count,
    sampleSize: count,
    lowSample: false,
    partial: false,
  };
}
