import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type { DeploymentFact, IncidentFact } from '../facts';
import { windowEndingAt } from '../windows';
import {
  deploymentReworkRate,
  deploymentReworkRateDefinition,
} from './deployment-rework-rate';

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

/** An incident with the given causing run number. */
function incident(
  issueNumber: number,
  causedByRunNumber: number | null,
): IncidentFact {
  return {
    issueNumber,
    openedAt: new Date('2026-12-20T08:00:00Z'),
    closedAt: new Date('2026-12-20T09:00:00Z'),
    causedByRunNumber,
  };
}

const deployments = [
  planned(1, '2026-12-22T23:59:59Z'), // the day before the window
  planned(2, '2026-12-23T08:00:00Z'),
  unplanned(3, '2026-12-24T10:00:00Z', 101),
  withoutRecord(4, '2026-12-24T16:00:00Z', 'missing'), // left out
  unplanned(5, '2026-12-26T12:00:00Z', 102), // resolves 102 and fails itself
  withoutRecord(6, '2026-12-27T09:00:00Z', 'invalid'), // left out
  unplanned(7, '2026-12-27T18:00:00Z', 999), // broken link; left out
  planned(8, '2026-12-28T10:00:00Z'),
  planned(9, '2026-12-29T09:00:00Z'), // the day of asOf
  unplanned(10, '2026-12-29T15:00:00Z', 101), // after asOf
];

const incidents = [
  incident(101, 1),
  incident(102, 3),
  incident(103, 5), // caused by the unplanned deployment 5
];

describe('deploymentReworkRate (FR-001, FR-004)', () => {
  it('gives the unplanned deployments as a share of the deployments with complete deployment data', () => {
    const metric = deploymentReworkRate({ deployments, incidents }, week);

    // In the window: 2 to 9. Left out: 4, 6, 7. Sample: 2, 3, 5, 8, 9.
    // Unplanned: 3, 5. 2 / 5.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 0.4,
      unit: 'ratio',
      sampleSize: 5,
      sampleOf: 'deployments',
      attribution: 'deployment_time',
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('counts an unplanned deployment that causes an incident itself as unplanned', () => {
    const withoutOwnIncident = deploymentReworkRate(
      {
        deployments,
        incidents: incidents.filter((item) => item.issueNumber !== 103),
      },
      week,
    );

    expect(withoutOwnIncident).toMatchObject({ value: 0.4, sampleSize: 5 });
  });

  it('leaves out an unplanned deployment whose incident is not stored', () => {
    const metric = deploymentReworkRate(
      {
        deployments,
        incidents: incidents.filter((item) => item.issueNumber !== 102),
      },
      week,
    );

    // Deployment 5 now has a broken link. Sample: 2, 3, 8, 9.
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 4,
    });
  });

  it('gives 0, not no data, when no deployment in the window is unplanned', () => {
    const metric = deploymentReworkRate(
      {
        deployments: [
          ...deployments.filter((item) => item.type !== 'unplanned'),
          planned(11, '2026-12-25T12:00:00Z'),
          planned(12, '2026-12-26T12:00:00Z'),
        ],
        incidents,
      },
      week,
    );

    // Sample: 2, 8, 9, 11, 12; 4 and 6 are left out.
    expect(metric).toMatchObject({ status: 'ok', value: 0, sampleSize: 5 });
  });

  it('puts each deployment into the daily bucket of its deployment time, with the rate of the bucket', () => {
    const metric = deploymentReworkRate({ deployments, incidents }, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 0, 1), // 2
      bucket('2026-12-24', 1, 1), // 3 unplanned; 4 left out
      bucket('2026-12-25', null, 0),
      bucket('2026-12-26', 1, 1), // 5 unplanned
      bucket('2026-12-27', null, 0), // 6 and 7 left out
      bucket('2026-12-28', 0, 1), // 8
      { ...bucket('2026-12-29', 0, 1), partial: true }, // 9; 10 is after asOf
    ]);
  });

  it('puts the deployments into weekly buckets in the 90-day window', () => {
    const metric = deploymentReworkRate(
      { deployments, incidents },
      windowEndingAt(asOf, 90),
    );

    // Deployment 1 is in the 90-day window too: 2 unplanned of 6.
    expect(metric.value).toBeCloseTo(2 / 6, 10);
    expect(metric.sampleSize).toBe(6);
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29: 2 unplanned of 5.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 0.4,
      sampleSize: 5,
      lowSample: false,
      partial: true,
    });
    // Deployment 1 is in the bucket before it.
    expect(metric.trend?.at(-2)).toMatchObject({ value: 0, sampleSize: 1 });
  });

  it('has no data when the deployments in the window have no complete deployment data', () => {
    const metric = deploymentReworkRate(
      {
        deployments: [deployments[3], deployments[5], deployments[6]],
        incidents,
      },
      week,
    );

    // 4 and 6 have no valid record; 7 has a broken link.
    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has no data without deployments in the window', () => {
    const metric = deploymentReworkRate(
      { deployments: [deployments[0], deployments[9]], incidents },
      week,
    );

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
    });
  });

  it('has insufficient data with a sample of 1 to 4, and keeps the bucket values', () => {
    const metric = deploymentReworkRate(
      { deployments: deployments.slice(0, 5), incidents },
      week,
    );

    // In the window: 2, 3, 4, 5; 4 is left out.
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 3,
    });
    expect(metric.trend?.[1]).toMatchObject({
      value: 1,
      sampleSize: 1,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1', () => {
    const metric = deploymentReworkRate(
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

describe('deploymentReworkRateDefinition (FR-006)', () => {
  it('is a DORA metric attributed by the deployment time', () => {
    const definition: MetricDefinition = deploymentReworkRateDefinition;

    expect(definition.origin).toBe('dora');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'deployment_time',
      rule: 'Time of the deployment',
    });
  });

  it('states both exclusions and the unplanned deployment that fails itself', () => {
    const { countedEvents } = deploymentReworkRateDefinition;

    expect(countedEvents).toMatch(/record is missing or invalid is left out/);
    expect(countedEvents).toMatch(/names no stored incident is left out/);
    expect(countedEvents).toMatch(
      /causes an incident itself still counts as unplanned/,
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
