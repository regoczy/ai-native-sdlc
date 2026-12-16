import {
  dashboardResponseSchema,
  type DashboardMeta,
} from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import { computeDashboard } from './dashboard';
import { changeFailRate } from './delivery/change-fail-rate';
import { changeLeadTime } from './delivery/change-lead-time';
import { deploymentFrequency } from './delivery/deployment-frequency';
import { deploymentReworkRate } from './delivery/deployment-rework-rate';
import { failedDeploymentRecoveryTime } from './delivery/failed-deployment-recovery-time';
import type {
  AuthorType,
  ChangeFact,
  DeploymentFact,
  Facts,
  IncidentFact,
} from './facts';
import { windowEndingAt } from './windows';

const asOf = new Date('2026-12-29T14:03:11Z');

/** Facts with no rows; a test adds the rows it needs. */
const noFacts: Facts = {
  changes: [],
  aiReviewRounds: [],
  reviewFindings: [],
  changeFixLinks: [],
  deployments: [],
  deploymentCommits: [],
  incidents: [],
  acceptanceScenarios: [],
  traceabilitySnapshot: null,
};

/** A merged change; `firstDeploymentRunNumber` null means awaiting deployment. */
function change(
  prNumber: number,
  mergedAt: string,
  firstDeploymentRunNumber: number | null,
  authorType: AuthorType = 'agent',
): ChangeFact {
  return {
    prNumber,
    openedAt: new Date(Date.parse(mergedAt) - 3_600_000),
    mergedAt: new Date(mergedAt),
    firstCommitAuthoredAt: new Date(Date.parse(mergedAt) - 7_200_000),
    mergeCommitSha: `merge-sha-${prNumber}`,
    authorType,
    aiAssisted: authorType === 'agent',
    workflowVersion: authorType === 'agent' ? 'v1' : null,
    specRefs: [],
    firstDeploymentRunNumber,
  };
}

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

/** An incident; `closedAt` null means it is still open. */
function incident(
  issueNumber: number,
  openedAt: string,
  causedByRunNumber: number | null,
  closedAt: string | null = null,
): IncidentFact {
  return {
    issueNumber,
    openedAt: new Date(openedAt),
    closedAt: closedAt === null ? null : new Date(closedAt),
    causedByRunNumber,
  };
}

/** A `meta` object for the 7-day window, to check the whole response. */
const meta: DashboardMeta = {
  productName: 'AI-native SDLC metrics',
  repository: 'regoczy/ai-native-sdlc',
  timezone: 'UTC',
  asOf: asOf.toISOString(),
  stale: false,
  refreshIntervalMinutes: 60,
  minSampleSize: 5,
  window: {
    days: 7,
    from: '2026-12-23T00:00:00.000Z',
    to: asOf.toISOString(),
  },
  bucket: 'day',
};

/**
 * A small dataset for the 7-day window (2026-12-23 00:00 UTC to `asOf`).
 *
 * Deployments in the window: 11 (valid), 12 (missing record), 13 (invalid
 * record), 14 (unplanned, resolves #21), 15 (unplanned, names #99, not an
 * incident), 16 (valid). Deployment 10 is before the window and has a missing
 * record.
 */
const facts: Facts = {
  ...noFacts,
  changes: [
    change(1, '2026-12-01T10:00:00Z', 10),
    change(2, '2026-12-23T08:00:00Z', 11),
    change(3, '2026-12-24T08:00:00Z', 12),
    change(4, '2026-12-25T08:00:00Z', 14),
    change(5, '2026-12-26T08:00:00Z', 16),
    change(6, '2026-12-27T08:00:00Z', 16),
    // Awaiting deployment: #9 merged before the window, #7 in it.
    change(9, '2026-12-10T08:00:00Z', null),
    change(7, '2026-12-28T08:00:00Z', null),
    // Bot changes: #30 merged in the window, #31 before it, #32 awaiting.
    change(30, '2026-12-24T09:00:00Z', 12, 'bot'),
    change(31, '2026-12-20T09:00:00Z', 10, 'bot'),
    change(32, '2026-12-28T09:00:00Z', null, 'bot'),
  ],
  deployments: [
    withoutRecord(10, '2026-12-01T12:00:00Z', 'missing'),
    planned(11, '2026-12-23T12:00:00Z'),
    withoutRecord(12, '2026-12-24T12:00:00Z', 'missing'),
    withoutRecord(13, '2026-12-25T10:00:00Z', 'invalid'),
    unplanned(14, '2026-12-25T12:00:00Z', 21),
    unplanned(15, '2026-12-26T10:00:00Z', 99),
    planned(16, '2026-12-27T12:00:00Z'),
  ],
  incidents: [
    // Opened before the window: no warning even though its link is missing.
    incident(20, '2026-12-02T08:00:00Z', null, '2026-12-02T10:00:00Z'),
    incident(21, '2026-12-24T14:00:00Z', 12, '2026-12-25T12:00:00Z'),
    incident(22, '2026-12-26T14:00:00Z', null, '2026-12-26T18:00:00Z'),
    incident(23, '2026-12-27T14:00:00Z', 98),
    // Open since before the window.
    incident(24, '2026-12-05T08:00:00Z', 10),
  ],
};

describe('computeDashboard', () => {
  it('returns the five delivery metrics as the metric calculations give them', () => {
    const window = windowEndingAt(asOf, 7);

    const result = computeDashboard(facts, asOf, 7);

    expect(result.delivery).toEqual({
      changeLeadTime: changeLeadTime(facts, window),
      deploymentFrequency: deploymentFrequency(facts, window),
      failedDeploymentRecoveryTime: failedDeploymentRecoveryTime(facts, window),
      changeFailRate: changeFailRate(facts, window),
      deploymentReworkRate: deploymentReworkRate(facts, window),
    });
    expect(result.delivery.deploymentFrequency.sampleSize).toBe(6);
    expect(result.delivery.changeLeadTime.sampleSize).toBe(5);
  });

  it('gives a response that passes the schema with a meta object', () => {
    const result = computeDashboard(facts, asOf, 7);

    expect(dashboardResponseSchema.safeParse({ meta, ...result }).success).toBe(
      true,
    );
  });

  it.each([7, 30, 90] as const)(
    'gives no data, an empty context, and no warning without facts (%i days)',
    (days) => {
      const result = computeDashboard(noFacts, asOf, days);

      for (const metric of Object.values(result.delivery)) {
        expect(metric.status).toBe('no_data');
        expect(metric.value).toBeNull();
      }
      expect(result.context).toEqual({
        botChangesExcluded: 0,
        awaitingDeployment: [],
        openIncidents: 0,
      });
      expect(result.dataQuality).toEqual([]);
    },
  );

  it('counts the bot changes merged in the window only', () => {
    expect(computeDashboard(facts, asOf, 7).context.botChangesExcluded).toBe(2);
    expect(computeDashboard(facts, asOf, 30).context.botChangesExcluded).toBe(
      3,
    );
  });

  it('lists every non-bot change awaiting deployment, in ascending order and in every window', () => {
    for (const days of [7, 30, 90] as const) {
      expect(
        computeDashboard(facts, asOf, days).context.awaitingDeployment,
      ).toEqual([7, 9]);
    }
  });

  it('counts every open incident, whatever the window', () => {
    for (const days of [7, 30, 90] as const) {
      expect(computeDashboard(facts, asOf, days).context.openIncidents).toBe(2);
    }
  });

  it('warns about the deployment records and links of the window, in the order of the codes', () => {
    expect(computeDashboard(facts, asOf, 7).dataQuality).toEqual([
      { code: 'deployment_record_missing', count: 1, refs: ['deploy-12'] },
      { code: 'deployment_record_invalid', count: 1, refs: ['deploy-13'] },
      {
        code: 'unplanned_deployment_not_incident',
        count: 1,
        refs: ['deploy-15'],
      },
      { code: 'incident_missing_deployment', count: 1, refs: ['#22'] },
      { code: 'incident_unknown_deployment', count: 1, refs: ['#23'] },
    ]);
  });

  it('counts the items before the 7-day window in the 30-day window', () => {
    const dataQuality = computeDashboard(facts, asOf, 30).dataQuality;

    expect(dataQuality).toContainEqual({
      code: 'deployment_record_missing',
      count: 2,
      refs: ['deploy-10', 'deploy-12'],
    });
    expect(dataQuality).toContainEqual({
      code: 'incident_missing_deployment',
      count: 2,
      refs: ['#20', '#22'],
    });
  });

  it('lists at most 20 references, oldest first, and counts every affected item', () => {
    // 25 deployments without a record, one per hour from 2026-12-28 00:00,
    // given newest first.
    const deployments = Array.from({ length: 25 }, (_, index) =>
      withoutRecord(
        100 + index,
        new Date(
          Date.parse('2026-12-28T00:00:00Z') + index * 3_600_000,
        ).toISOString(),
        'invalid',
      ),
    ).reverse();

    const [warning] = computeDashboard(
      { ...noFacts, deployments },
      asOf,
      7,
    ).dataQuality;

    expect(warning).toEqual({
      code: 'deployment_record_invalid',
      count: 25,
      refs: Array.from({ length: 20 }, (_, index) => `deploy-${100 + index}`),
    });
  });

  it('orders references with the same time by their number', () => {
    const deployments = [
      withoutRecord(42, '2026-12-28T00:00:00Z', 'missing'),
      withoutRecord(41, '2026-12-28T00:00:00Z', 'missing'),
    ];

    expect(
      computeDashboard({ ...noFacts, deployments }, asOf, 7).dataQuality,
    ).toEqual([
      {
        code: 'deployment_record_missing',
        count: 2,
        refs: ['deploy-41', 'deploy-42'],
      },
    ]);
  });

  it('is pure: it leaves its input unchanged and gives the same result again', () => {
    const before = structuredClone(facts);

    const first = computeDashboard(facts, asOf, 30);
    const second = computeDashboard(facts, asOf, 30);

    expect(facts).toEqual(before);
    expect(second).toEqual(first);
  });
});
