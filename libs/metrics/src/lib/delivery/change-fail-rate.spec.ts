import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type { DeploymentFact, IncidentFact } from '../facts';
import { windowEndingAt } from '../windows';
import { changeFailRate, changeFailRateDefinition } from './change-fail-rate';

const asOf = new Date('2026-12-29T14:03:11Z');

/** The 7-day window: 2026-12-23 00:00 UTC to `asOf`, one bucket per day. */
const week = windowEndingAt(asOf, 7);

/** A planned deployment with a valid record. */
function planned(runNumber: number, deployedAt: string): DeploymentFact {
  return {
    runNumber,
    sha: `deploy-sha-${runNumber}`,
    deployedAt: new Date(deployedAt),
    recordStatus: 'valid',
    type: 'planned',
    resolvesIncidentNumber: null,
  };
}

/** An unplanned deployment that resolves the given incident. */
function unplanned(
  runNumber: number,
  deployedAt: string,
  resolvesIncidentNumber: number,
): DeploymentFact {
  return {
    runNumber,
    sha: `deploy-sha-${runNumber}`,
    deployedAt: new Date(deployedAt),
    recordStatus: 'valid',
    type: 'unplanned',
    resolvesIncidentNumber,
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
    sha: `deploy-sha-${runNumber}`,
    deployedAt: new Date(deployedAt),
    recordStatus,
    type: null,
    resolvesIncidentNumber: null,
  };
}

/** An incident with the given causing run number; `closed` sets a closing time. */
function incident(
  issueNumber: number,
  causedByRunNumber: number | null,
  closed = true,
): IncidentFact {
  return {
    issueNumber,
    openedAt: new Date('2026-12-20T08:00:00Z'),
    closedAt: closed ? new Date('2026-12-20T09:00:00Z') : null,
    causedByRunNumber,
  };
}

const deployments = [
  planned(1, '2026-12-22T23:59:59Z'), // the day before the window; failed
  planned(2, '2026-12-23T08:00:00Z'), // failed by two incidents
  planned(3, '2026-12-24T10:00:00Z'),
  withoutRecord(4, '2026-12-24T16:00:00Z', 'missing'), // failed
  unplanned(5, '2026-12-26T12:00:00Z', 101), // resolves 101 and fails itself
  withoutRecord(6, '2026-12-27T09:00:00Z', 'invalid'),
  planned(7, '2026-12-29T09:00:00Z'), // the day of asOf
  planned(8, '2026-12-29T15:00:00Z'), // after asOf; failed
];

const incidents = [
  incident(101, 2, false), // still open: deployment 2 is failed already
  incident(102, 2),
  incident(103, 4),
  incident(104, 5),
  incident(105, 8),
  incident(106, 1),
  incident(201, null), // names no deployment
  incident(202, 99), // names a deployment that is not stored
];

describe('changeFailRate (FR-001, FR-004)', () => {
  it('gives the failed deployments in the window as a share of the deployments in the window', () => {
    const metric = changeFailRate({ deployments, incidents }, week);

    // In the window: 2, 3, 4, 5, 6, 7. Failed: 2, 4, 5. 3 / 6.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 0.5,
      unit: 'ratio',
      sampleSize: 6,
      sampleOf: 'deployments',
      attribution: 'deployment_time',
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('counts an unplanned deployment that causes an incident itself as failed', () => {
    const withoutFailedFix = changeFailRate(
      {
        deployments,
        incidents: incidents.filter((item) => item.issueNumber !== 104),
      },
      week,
    );

    // Failed without incident 104: 2 and 4. 2 / 6.
    expect(withoutFailedFix.value).toBeCloseTo(1 / 3, 10);
    expect(changeFailRate({ deployments, incidents }, week).value).toBe(0.5);
  });

  it('counts a deployment with several incidents once', () => {
    const metric = changeFailRate(
      { deployments, incidents: [...incidents, incident(107, 2)] },
      week,
    );

    expect(metric.value).toBe(0.5);
  });

  it('gives 0, not no data, when deployments in the window caused no incident', () => {
    const metric = changeFailRate({ deployments, incidents: [] }, week);

    expect(metric).toMatchObject({ status: 'ok', value: 0, sampleSize: 6 });
  });

  it('puts each deployment into the daily bucket of its deployment time, with the rate of the bucket', () => {
    const metric = changeFailRate({ deployments, incidents }, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 1, 1), // 2 failed
      bucket('2026-12-24', 0.5, 2), // 3, and 4 failed
      bucket('2026-12-25', null, 0),
      bucket('2026-12-26', 1, 1), // 5 failed
      bucket('2026-12-27', 0, 1), // 6
      bucket('2026-12-28', null, 0),
      { ...bucket('2026-12-29', 0, 1), partial: true }, // 7; 8 is after asOf
    ]);
  });

  it('puts the deployments into weekly buckets in the 90-day window', () => {
    const metric = changeFailRate(
      { deployments, incidents },
      windowEndingAt(asOf, 90),
    );

    // Deployment 1 is in the 90-day window too: 4 failed of 7.
    expect(metric.value).toBeCloseTo(4 / 7, 10);
    expect(metric.sampleSize).toBe(7);
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29: 3 failed of 6.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 0.5,
      sampleSize: 6,
      lowSample: false,
      partial: true,
    });
    // Deployment 1 is in the bucket before it.
    expect(metric.trend?.at(-2)).toMatchObject({ value: 1, sampleSize: 1 });
  });

  it('has no data without deployments in the window, even with incidents', () => {
    const metric = changeFailRate(
      { deployments: [deployments[0], deployments[7]], incidents },
      week,
    );

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and keeps the bucket values', () => {
    const metric = changeFailRate(
      { deployments: deployments.slice(0, 5), incidents },
      week,
    );

    // In the window: 2, 3, 4, 5.
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 4,
    });
    expect(metric.trend?.[1]).toMatchObject({
      value: 0.5,
      sampleSize: 2,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1', () => {
    const metric = changeFailRate(
      { deployments: [deployments[2]], incidents },
      week,
    );

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 1,
    });
  });
});

describe('changeFailRateDefinition (FR-006)', () => {
  it('is a DORA metric attributed by the deployment time', () => {
    const definition: MetricDefinition = changeFailRateDefinition;

    expect(definition.origin).toBe('dora');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'deployment_time',
      rule: 'Time of the deployment',
    });
  });

  it('states that an unplanned deployment that causes an incident counts as failed', () => {
    expect(changeFailRateDefinition.countedEvents).toMatch(
      /unplanned deployment that causes an incident itself counts as failed/,
    );
  });
});

/** A daily trend bucket that is not partial. */
function bucket(day: string, value: number | null, sampleSize: number) {
  return {
    from: day,
    to: day,
    value,
    sampleSize,
    lowSample: sampleSize < 5,
    partial: false,
  };
}
