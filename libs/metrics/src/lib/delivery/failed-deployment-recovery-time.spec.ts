import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type { DeploymentFact, IncidentFact } from '../facts';
import { windowEndingAt } from '../windows';
import {
  failedDeploymentRecoveryTime,
  failedDeploymentRecoveryTimeDefinition,
} from './failed-deployment-recovery-time';

const asOf = new Date('2026-12-29T14:03:11Z');

/** The 7-day window: 2026-12-23 00:00 UTC to `asOf`, one bucket per day. */
const week = windowEndingAt(asOf, 7);

/** A planned deployment with a valid record. */
function deployment(runNumber: number, deployedAt: string): DeploymentFact {
  return {
    runNumber,
    sha: `deploy-sha-${runNumber}`,
    deployedAt: new Date(deployedAt),
    recordStatus: 'valid',
    type: 'planned',
    resolvesIncidentNumber: null,
  };
}

/** An incident with the given causing run number, opening, and closing. */
function incident(
  issueNumber: number,
  causedByRunNumber: number | null,
  openedAt: string,
  closedAt: string | null,
): IncidentFact {
  return {
    issueNumber,
    openedAt: new Date(openedAt),
    closedAt: closedAt === null ? null : new Date(closedAt),
    causedByRunNumber,
  };
}

const deployments = [
  deployment(1, '2026-12-22T23:59:59Z'), // the day before the window
  deployment(2, '2026-12-24T10:00:00Z'),
  deployment(3, '2026-12-26T12:00:00Z'),
  deployment(4, '2026-12-29T09:00:00Z'), // the day of asOf
  deployment(5, '2026-12-29T15:00:00Z'), // after asOf
];

// Recovery times in hours, calculated by hand from the opening to the closing
// of the incident.
const measured = [
  incident(101, 2, '2026-12-24T12:00:00Z', '2026-12-24T14:00:00Z'), // 2
  incident(102, 2, '2026-12-24T11:00:00Z', '2026-12-25T11:00:00Z'), // 24
  incident(103, 3, '2026-12-26T13:00:00Z', '2026-12-26T19:00:00Z'), // 6
  incident(104, 3, '2026-12-26T13:00:00Z', '2026-12-28T13:00:00Z'), // 48
  incident(105, 4, '2026-12-29T10:00:00Z', '2026-12-29T13:00:00Z'), // 3
];

const notMeasured = [
  incident(201, 2, '2026-12-25T08:00:00Z', null), // still open
  incident(202, null, '2026-12-25T08:00:00Z', '2026-12-25T09:00:00Z'), // names no deployment
  incident(203, 99, '2026-12-25T08:00:00Z', '2026-12-25T09:00:00Z'), // names a deployment that is not stored
  incident(204, 1, '2026-12-23T08:00:00Z', '2026-12-24T09:00:00Z'), // caused before the window, closed in it
  incident(205, 5, '2026-12-29T15:30:00Z', '2026-12-29T16:00:00Z'), // caused after asOf
];

describe('failedDeploymentRecoveryTime (FR-001, FR-004)', () => {
  it('gives the median recovery time in hours of the closed incidents caused by a deployment in the window', () => {
    const metric = failedDeploymentRecoveryTime(
      { incidents: [...measured, ...notMeasured], deployments },
      week,
    );

    // Sorted: 2, 3, 6, 24, 48.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 6,
      unit: 'hours',
      sampleSize: 5,
      sampleOf: 'incidents',
      attribution: 'deployment_time',
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('gives the mean of the two middle recovery times for an even sample', () => {
    const metric = failedDeploymentRecoveryTime(
      {
        incidents: [
          ...measured,
          incident(106, 4, '2026-12-29T10:00:00Z', '2026-12-29T14:00:00Z'), // 4
        ],
        deployments,
      },
      week,
    );

    // Sorted: 2, 3, 4, 6, 24, 48.
    expect(metric.value).toBe(5);
    expect(metric.sampleSize).toBe(6);
  });

  it('puts each incident into the daily bucket of the deployment that caused it, with the median of the bucket', () => {
    const metric = failedDeploymentRecoveryTime(
      { incidents: [...measured, ...notMeasured], deployments },
      week,
    );

    expect(metric.trend).toEqual([
      bucket('2026-12-23', null, 0),
      bucket('2026-12-24', 13, 2), // 2 and 24
      bucket('2026-12-25', null, 0), // incident 102 closes here, but its cause is on 12-24
      bucket('2026-12-26', 27, 2), // 6 and 48
      bucket('2026-12-27', null, 0),
      bucket('2026-12-28', null, 0),
      { ...bucket('2026-12-29', 3, 1), partial: true },
    ]);
  });

  it('puts the incidents into weekly buckets in the 90-day window', () => {
    const metric = failedDeploymentRecoveryTime(
      { incidents: measured, deployments },
      windowEndingAt(asOf, 90),
    );

    expect(metric.value).toBe(6);
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29 and holds all five.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 6,
      sampleSize: 5,
      lowSample: false,
      partial: true,
    });
    expect(
      metric.trend?.slice(0, -1).every((item) => item.sampleSize === 0),
    ).toBe(true);
  });

  it('has no data when no incident caused by a deployment in the window is closed, even with deployments in it', () => {
    const metric = failedDeploymentRecoveryTime(
      { incidents: notMeasured, deployments },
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

  it('has no data without any incident', () => {
    const metric = failedDeploymentRecoveryTime(
      { incidents: [], deployments },
      week,
    );

    expect(metric).toMatchObject({ status: 'no_data', sampleSize: 0 });
  });

  it('has insufficient data with a sample of 1 to 4, and keeps the bucket values', () => {
    const metric = failedDeploymentRecoveryTime(
      { incidents: measured.slice(0, 4), deployments },
      week,
    );

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 4,
    });
    expect(metric.trend?.[1]).toMatchObject({
      value: 13,
      sampleSize: 2,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1', () => {
    const metric = failedDeploymentRecoveryTime(
      { incidents: [measured[4]], deployments },
      week,
    );

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 1,
    });
  });

  it('counts an incident once it is closed', () => {
    const closed = incident(
      201,
      2,
      '2026-12-25T08:00:00Z',
      '2026-12-25T20:00:00Z',
    ); // 12
    const metric = failedDeploymentRecoveryTime(
      { incidents: [...measured, closed], deployments },
      week,
    );

    // Sorted: 2, 3, 6, 12, 24, 48.
    expect(metric.sampleSize).toBe(6);
    expect(metric.value).toBe(9);
  });
});

describe('failedDeploymentRecoveryTimeDefinition (FR-006)', () => {
  it('is a DORA metric attributed by the deployment that caused the incident', () => {
    const definition: MetricDefinition = failedDeploymentRecoveryTimeDefinition;

    expect(definition.origin).toBe('dora');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'deployment_time',
      rule: 'Time of the deployment that caused the incident',
    });
  });

  it('states that open incidents and incidents with a broken link are left out', () => {
    expect(failedDeploymentRecoveryTimeDefinition.countedEvents).toMatch(
      /Open incidents are left out/,
    );
    expect(failedDeploymentRecoveryTimeDefinition.countedEvents).toMatch(
      /name no deployment/,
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
