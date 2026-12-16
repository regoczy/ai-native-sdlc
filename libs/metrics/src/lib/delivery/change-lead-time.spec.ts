import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type { AuthorType, ChangeFact, DeploymentFact } from '../facts';
import { windowEndingAt } from '../windows';
import { changeLeadTime, changeLeadTimeDefinition } from './change-lead-time';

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

/** A merged change with the given first commit author date and first deployment. */
function change(
  prNumber: number,
  firstCommitAuthoredAt: string,
  firstDeploymentRunNumber: number | null,
  options: { authorType?: AuthorType; mergedAt?: string } = {},
): ChangeFact {
  return {
    prNumber,
    openedAt: new Date(firstCommitAuthoredAt),
    mergedAt: new Date(options.mergedAt ?? firstCommitAuthoredAt),
    firstCommitAuthoredAt: new Date(firstCommitAuthoredAt),
    mergeCommitSha: `sha-${prNumber}`,
    authorType: options.authorType ?? 'agent',
    aiAssisted: true,
    workflowVersion: 'v1',
    specRefs: [],
    firstDeploymentRunNumber,
  };
}

const deployments = [
  deployment(1, '2026-12-22T23:59:59Z'), // the day before the window
  deployment(2, '2026-12-24T10:00:00Z'),
  deployment(3, '2026-12-26T12:00:00Z'),
  deployment(4, '2026-12-29T09:00:00Z'), // the day of asOf
  deployment(5, '2026-12-29T15:00:00Z'), // after asOf
];

// Lead times in hours, calculated by hand from the author date of the first
// commit to the deployment time of the first deployment.
const measured = [
  change(11, '2026-12-24T08:00:00Z', 2), // 2
  change(12, '2026-12-23T10:00:00Z', 2), // 24
  change(13, '2026-12-26T06:00:00Z', 3), // 6
  change(14, '2026-12-20T12:00:00Z', 3, { mergedAt: '2026-12-21T12:00:00Z' }), // 144, merged before the window
  change(15, '2026-12-29T00:00:00Z', 4), // 9
];

const notMeasured = [
  change(21, '2026-12-28T00:00:00Z', 4, { authorType: 'bot' }),
  change(22, '2026-12-27T00:00:00Z', null), // awaiting deployment
  change(23, '2026-12-22T20:00:00Z', 1), // deployed before the window
  change(24, '2026-12-29T10:00:00Z', 5, { mergedAt: '2026-12-29T11:00:00Z' }), // merged in the window, deployed after asOf
  change(25, '2026-12-27T00:00:00Z', 99), // first deployment not stored
];

describe('changeLeadTime (FR-001, FR-004)', () => {
  it('gives the median lead time in hours of the non-bot changes first deployed in the window', () => {
    const metric = changeLeadTime(
      { changes: [...measured, ...notMeasured], deployments },
      week,
    );

    // Sorted: 2, 6, 9, 24, 144.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 9,
      unit: 'hours',
      sampleSize: 5,
      sampleOf: 'changes',
      attribution: 'deployment_time',
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('gives the mean of the two middle lead times for an even sample', () => {
    const metric = changeLeadTime(
      {
        changes: [...measured, change(16, '2026-12-28T18:00:00Z', 4)], // 15
        deployments,
      },
      week,
    );

    // Sorted: 2, 6, 9, 15, 24, 144.
    expect(metric.value).toBe(12);
    expect(metric.sampleSize).toBe(6);
  });

  it('puts each change into the daily bucket of its first deployment, with the median of the bucket', () => {
    const metric = changeLeadTime(
      { changes: [...measured, ...notMeasured], deployments },
      week,
    );

    expect(metric.trend).toEqual([
      bucket('2026-12-23', null, 0),
      bucket('2026-12-24', 13, 2), // 2 and 24
      bucket('2026-12-25', null, 0),
      bucket('2026-12-26', 75, 2), // 6 and 144
      bucket('2026-12-27', null, 0),
      bucket('2026-12-28', null, 0),
      { ...bucket('2026-12-29', 9, 1), partial: true },
    ]);
  });

  it('puts the changes into weekly buckets in the 90-day window', () => {
    const metric = changeLeadTime(
      { changes: measured, deployments },
      windowEndingAt(asOf, 90),
    );

    expect(metric.value).toBe(9);
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29 and holds all five.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 9,
      sampleSize: 5,
      lowSample: false,
      partial: true,
    });
    expect(
      metric.trend?.slice(0, -1).every((item) => item.sampleSize === 0),
    ).toBe(true);
  });

  it('has no data when no change was deployed in the window, even with deployments in it', () => {
    const metric = changeLeadTime({ changes: notMeasured, deployments }, week);

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and keeps the bucket values', () => {
    const metric = changeLeadTime(
      { changes: measured.slice(0, 4), deployments },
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
    const metric = changeLeadTime(
      { changes: [measured[4]], deployments },
      week,
    );

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 1,
    });
  });

  it('counts a change opened by a person like one opened by an agent', () => {
    const metric = changeLeadTime(
      {
        changes: measured.map((item) => ({ ...item, authorType: 'person' })),
        deployments,
      },
      week,
    );

    expect(metric.sampleSize).toBe(5);
    expect(metric.value).toBe(9);
  });
});

describe('changeLeadTimeDefinition (FR-006)', () => {
  it('is a DORA metric attributed by the first production deployment', () => {
    const definition: MetricDefinition = changeLeadTimeDefinition;

    expect(definition.origin).toBe('dora');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'deployment_time',
      rule: "Time of the change's first production deployment",
    });
  });

  it('states the limitation of the author date', () => {
    expect(changeLeadTimeDefinition.limitations).toHaveLength(1);
    expect(changeLeadTimeDefinition.limitations[0]).toMatch(/author date/);
    expect(changeLeadTimeDefinition.limitations[0]).toMatch(/set or rewrite/);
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
