import {
  dashboardResponseSchema,
  dataQualityCodeSchema,
  type DashboardMeta,
} from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import { aiAssistedShare } from './ai-workflow/ai-assisted-share';
import { aiReviewEscapeRate } from './ai-workflow/ai-review-escape-rate';
import { aiReviewFindings } from './ai-workflow/ai-review-findings';
import { followUpFixRate } from './ai-workflow/follow-up-fix-rate';
import { reviewFixRounds } from './ai-workflow/review-fix-rounds';
import { aiAssistedComparison, CORRELATION_NOTE } from './comparison';
import { computeDashboard } from './dashboard';
import { changeFailRate } from './delivery/change-fail-rate';
import { changeLeadTime } from './delivery/change-lead-time';
import { deploymentFrequency } from './delivery/deployment-frequency';
import { deploymentReworkRate } from './delivery/deployment-rework-rate';
import { failedDeploymentRecoveryTime } from './delivery/failed-deployment-recovery-time';
import type {
  AiReviewRoundFact,
  AuthorType,
  ChangeFact,
  DeploymentFact,
  Facts,
  IncidentFact,
  RecordStatus,
  TraceabilitySnapshotFact,
} from './facts';
import { scenarioCoverage } from './traceability/scenario-coverage';
import { specReferenceShare } from './traceability/spec-reference-share';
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

/** The AI review round of one commit of a change, submitted before every merge. */
function round(
  prNumber: number,
  commit: number,
  resultStatus: RecordStatus = 'valid',
): AiReviewRoundFact {
  return {
    prNumber,
    commitSha: `commit-sha-${prNumber}-${commit}`,
    firstSubmittedAt: new Date('2026-11-30T12:00:00Z'),
    resultStatus,
  };
}

/** A scenario snapshot of an available report; a test overrides what it needs. */
function snapshot(
  overrides: Partial<TraceabilitySnapshotFact> = {},
): TraceabilitySnapshotFact {
  return {
    commitSha: '0123456789abcdef0123456789abcdef01234567',
    generatedAt: new Date('2026-12-29T13:40:00Z'),
    unknownScenarioIds: [],
    reportAvailable: true,
    ...overrides,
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

/**
 * The dataset above with AI review rounds and a scenario snapshot.
 *
 * Non-bot changes merged in the 7-day window: #2 to #7. #2 and #6 have no
 * round. #3 has three rounds, two of them unreadable; #5 has one unreadable
 * round; #4 and #7 have one valid round each. Merged before the 7-day window
 * and in the 30-day window: #1 with one unreadable round, and #9 without a
 * round. The bot change #30 has an unreadable round, which counts nowhere.
 * The rounds are given out of order.
 *
 * The snapshot has 3 scenarios, 2 of them covered, and 2 unknown scenario
 * IDs; the latest CI run on main had no readable report.
 */
const reviewFacts: Facts = {
  ...facts,
  aiReviewRounds: [
    round(5, 1, 'missing'),
    round(30, 1, 'invalid'),
    round(3, 1),
    round(3, 2, 'missing'),
    round(3, 3, 'invalid'),
    round(7, 1),
    round(4, 1),
    round(1, 1, 'invalid'),
  ],
  acceptanceScenarios: [
    {
      scenarioId: '001/US1-AS1',
      specId: '001',
      coveringTests: ['001/US1-AS1 shows the delivery metrics'],
    },
    {
      scenarioId: '001/US1-AS2',
      specId: '001',
      coveringTests: ['001/US1-AS2 changes the window'],
    },
    { scenarioId: '001/US2-AS1', specId: '001', coveringTests: [] },
  ],
  traceabilitySnapshot: snapshot({
    unknownScenarioIds: ['001/US9-AS2', '001/US2-AS9'],
    reportAvailable: false,
  }),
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

  it('returns the five AI workflow metrics as the metric calculations give them', () => {
    const window = windowEndingAt(asOf, 7);

    const result = computeDashboard(reviewFacts, asOf, 7);

    expect(result.aiWorkflow).toEqual({
      aiAssistedShare: aiAssistedShare(reviewFacts, window),
      aiReviewFindings: aiReviewFindings(reviewFacts, window),
      reviewFixRounds: reviewFixRounds(reviewFacts, window),
      aiReviewEscapeRate: aiReviewEscapeRate(reviewFacts, window),
      followUpFixRate: followUpFixRate(reviewFacts, window),
    });
    // Merged in the window: 6 non-bot changes, 4 of them reviewed (#3, #4,
    // #5, #7), and 2 of those with complete AI review data (#4, #7).
    expect(result.aiWorkflow.aiAssistedShare.sampleSize).toBe(6);
    expect(result.aiWorkflow.reviewFixRounds).toMatchObject({
      sampleSize: 4,
      max: 3,
    });
    expect(result.aiWorkflow.aiReviewFindings.sampleSize).toBe(2);
  });

  it('returns the two traceability metrics as the metric calculations give them', () => {
    const window = windowEndingAt(asOf, 7);

    const result = computeDashboard(reviewFacts, asOf, 7);

    expect(result.traceability).toEqual({
      specReferenceShare: specReferenceShare(reviewFacts, window),
      scenarioCoverage: scenarioCoverage(reviewFacts),
    });
    expect(result.traceability.scenarioCoverage).toMatchObject({
      sampleSize: 3,
      trend: null,
      snapshot: {
        commitSha: '0123456789abcdef0123456789abcdef01234567',
        generatedAt: '2026-12-29T13:40:00.000Z',
      },
      uncoveredScenarioIds: ['001/US2-AS1'],
    });
  });

  it('gives the same scenario coverage for every window', () => {
    const coverage = computeDashboard(reviewFacts, asOf, 7).traceability
      .scenarioCoverage;

    for (const days of [30, 90] as const) {
      expect(
        computeDashboard(reviewFacts, asOf, days).traceability.scenarioCoverage,
      ).toEqual(coverage);
    }
  });

  it('returns the comparison of AI-assisted and other changes as its calculation gives it', () => {
    const result = computeDashboard(reviewFacts, asOf, 30);

    expect(result.comparison).toEqual(
      aiAssistedComparison(reviewFacts, windowEndingAt(asOf, 30)),
    );
    expect(result.comparison.note).toBe(CORRELATION_NOTE);
  });

  it.each([
    ['without review rounds and a snapshot', facts],
    ['with review rounds and a snapshot', reviewFacts],
  ])(
    'gives a response that passes the schema with a meta object (%s)',
    (_case, input) => {
      const result = computeDashboard(input, asOf, 7);

      expect(
        dashboardResponseSchema.safeParse({ meta, ...result }).success,
      ).toBe(true);
    },
  );

  it.each([7, 30, 90] as const)(
    'gives no data, an empty context, and no warning without facts (%i days)',
    (days) => {
      const result = computeDashboard(noFacts, asOf, days);

      for (const metric of [
        ...Object.values(result.delivery),
        ...Object.values(result.aiWorkflow),
        ...Object.values(result.traceability),
      ]) {
        expect(metric.status).toBe('no_data');
        expect(metric.value).toBeNull();
      }
      expect(result.traceability.scenarioCoverage.snapshot).toBeNull();
      expect(result.comparison.changeLeadTime.status).toBe(
        'no_comparison_group',
      );
      expect(result.comparison.followUpFixRate.status).toBe(
        'no_comparison_group',
      );
      expect(result.context).toEqual({
        botChangesExcluded: 0,
        awaitingDeployment: [],
        changesWithoutAiReview: 0,
        changesWithIncompleteAiReviewData: 0,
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

  it('counts the non-bot changes merged in the window that are not reviewed', () => {
    // 7 days: #2 and #6. 30 days: also #9. The bot changes #31 and #32 have
    // no round either and are not counted.
    expect(
      computeDashboard(reviewFacts, asOf, 7).context.changesWithoutAiReview,
    ).toBe(2);
    expect(
      computeDashboard(reviewFacts, asOf, 30).context.changesWithoutAiReview,
    ).toBe(3);
  });

  it('counts every non-bot change merged in the window as not reviewed when there are no rounds', () => {
    expect(computeDashboard(facts, asOf, 7).context).toMatchObject({
      changesWithoutAiReview: 6,
      changesWithIncompleteAiReviewData: 0,
    });
  });

  it('counts the reviewed changes merged in the window with incomplete AI review data, each once', () => {
    // 7 days: #3 (two unreadable rounds) and #5. 30 days: also #1. The bot
    // change #30 is not reviewed, whatever its round.
    expect(
      computeDashboard(reviewFacts, asOf, 7).context
        .changesWithIncompleteAiReviewData,
    ).toBe(2);
    expect(
      computeDashboard(reviewFacts, asOf, 30).context
        .changesWithIncompleteAiReviewData,
    ).toBe(3);
  });

  it('warns about the unreadable AI review results of the window: it counts and names each change once, oldest merge first', () => {
    // #3 has two unreadable rounds and is counted once.
    expect(computeDashboard(reviewFacts, asOf, 7).dataQuality).toContainEqual({
      code: 'ai_review_result_unreadable',
      count: 2,
      refs: ['#3', '#5'],
    });
    expect(computeDashboard(reviewFacts, asOf, 30).dataQuality).toContainEqual({
      code: 'ai_review_result_unreadable',
      count: 3,
      refs: ['#1', '#3', '#5'],
    });
  });

  it('counts the same changes in the warning about unreadable AI review results as in the context value', () => {
    for (const days of [7, 30, 90] as const) {
      const { context, dataQuality } = computeDashboard(
        reviewFacts,
        asOf,
        days,
      );

      expect(
        dataQuality.find(
          (warning) => warning.code === 'ai_review_result_unreadable',
        )?.count,
      ).toBe(context.changesWithIncompleteAiReviewData);
    }
  });

  it('does not warn about an unreadable AI review result of a bot change', () => {
    const result = computeDashboard(
      {
        ...noFacts,
        changes: [change(30, '2026-12-24T09:00:00Z', null, 'bot')],
        aiReviewRounds: [round(30, 1, 'invalid')],
      },
      asOf,
      7,
    );

    expect(result.dataQuality).toEqual([]);
    expect(result.context.changesWithIncompleteAiReviewData).toBe(0);
  });

  it('warns about the traceability report in every window: an unavailable report once, named by the commit of the snapshot, and unknown scenario IDs in character code order', () => {
    for (const days of [7, 30, 90] as const) {
      const dataQuality = computeDashboard(reviewFacts, asOf, days).dataQuality;

      expect(dataQuality).toContainEqual({
        code: 'traceability_report_unavailable',
        count: 1,
        refs: ['0123456'],
      });
      expect(dataQuality).toContainEqual({
        code: 'unknown_scenario_id_in_tests',
        count: 2,
        refs: ['001/US2-AS9', '001/US9-AS2'],
      });
    }
  });

  it('does not warn about the snapshot of an available report without unknown scenario IDs', () => {
    expect(
      computeDashboard(
        { ...noFacts, traceabilitySnapshot: snapshot() },
        asOf,
        7,
      ).dataQuality,
    ).toEqual([]);
  });

  it('lists at most 20 unknown scenario IDs and counts all of them', () => {
    // 25 IDs, 001/US1-AS10 to 001/US1-AS34, given in descending order.
    const unknownScenarioIds = Array.from(
      { length: 25 },
      (_, index) => `001/US1-AS${34 - index}`,
    );

    expect(
      computeDashboard(
        { ...noFacts, traceabilitySnapshot: snapshot({ unknownScenarioIds }) },
        asOf,
        7,
      ).dataQuality,
    ).toEqual([
      {
        code: 'unknown_scenario_id_in_tests',
        count: 25,
        refs: Array.from(
          { length: 20 },
          (_, index) => `001/US1-AS${10 + index}`,
        ),
      },
    ]);
  });

  it('names at least one item in every warning, so that no warning reads as an item that is not named', () => {
    for (const warning of computeDashboard(reviewFacts, asOf, 30).dataQuality) {
      expect(warning.refs, warning.code).toHaveLength(warning.count);
    }
  });

  it('gives a warning of every code in the order of the codes', () => {
    expect(
      computeDashboard(reviewFacts, asOf, 7).dataQuality.map(
        (warning) => warning.code,
      ),
    ).toEqual(dataQualityCodeSchema.options);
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
