import { comparisonSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import { aiAssistedComparison, CORRELATION_NOTE } from './comparison';
import type {
  AuthorType,
  ChangeFact,
  ChangeFixLinkFact,
  DeploymentFact,
} from './facts';
import { windowEndingAt } from './windows';

const asOf = new Date('2026-12-29T14:03:11Z');

/**
 * The 7-day window: 2026-12-23 00:00 UTC to `asOf`. Change lead time counts a
 * change whose first deployment is in it; the follow-up fix rate counts a
 * change whose observation period ends in it, that is, one merged between
 * 2026-12-09 00:00 and 2026-12-15 14:03:11 UTC.
 */
const week = windowEndingAt(asOf, 7);

const HOUR_MS = 60 * 60 * 1000;

/** Deployment 0 is before the window, deployment 1 is in it. */
const deployments: DeploymentFact[] = [
  deployment(0, '2026-12-20T12:00:00Z'),
  deployment(1, '2026-12-24T12:00:00Z'),
];

/** A successful production deployment. */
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

/** A change that is not deployed, merged at the given time. */
function change(
  prNumber: number,
  aiAssisted: boolean,
  mergedAt: string,
  authorType: AuthorType = aiAssisted ? 'agent' : 'person',
): ChangeFact {
  return {
    prNumber,
    openedAt: new Date('2026-11-01T00:00:00Z'),
    mergedAt: new Date(mergedAt),
    firstCommitAuthoredAt: new Date('2026-11-01T00:00:00Z'),
    mergeCommitSha: `merge-${prNumber}`,
    authorType,
    aiAssisted,
    workflowVersion: aiAssisted ? 'v2' : null,
    specRefs: [],
    firstDeploymentRunNumber: null,
  };
}

/**
 * A change first deployed by the given deployment, with the given lead time.
 * It is merged on 2026-12-20, so its observation period has not ended at
 * `asOf` and the follow-up fix rate does not count it.
 */
function deployed(
  prNumber: number,
  aiAssisted: boolean,
  hours: number,
  runNumber = 1,
  authorType?: AuthorType,
): ChangeFact {
  const deployedAt = deployments[runNumber].deployedAt.getTime();
  return {
    ...change(prNumber, aiAssisted, '2026-12-20T10:00:00Z', authorType),
    firstCommitAuthoredAt: new Date(deployedAt - hours * HOUR_MS),
    firstDeploymentRunNumber: runNumber,
  };
}

/** A link by which `fixing` states that it fixes or reverts `fixed`. */
function link(
  fixing: number,
  fixed: number,
  kind: ChangeFixLinkFact['kind'] = 'fixes_change',
): ChangeFixLinkFact {
  return { fixingPrNumber: fixing, fixedPrNumber: fixed, kind };
}

// Change lead time. AI-assisted: 2, 4, 6, 8, 10 hours, median 6. Other: 1, 3,
// 5, 7, 9 hours, median 5.
const leadTimeChanges = [
  deployed(1, true, 2),
  deployed(2, true, 4),
  deployed(3, true, 6),
  deployed(4, true, 8),
  deployed(5, true, 10),
  deployed(11, false, 1),
  deployed(12, false, 3),
  deployed(13, false, 5),
  deployed(14, false, 7),
  deployed(15, false, 9),
  deployed(16, false, 100, 1, 'bot'), // bot: left out
  deployed(17, false, 100, 0), // deployed before the window
  change(18, false, '2026-12-22T10:00:00Z'), // awaiting deployment
];

// Follow-up fix rate. The comment of each change gives the end of its
// observation period. AI-assisted: 21 to 25, fixed 21 and 22: 2 / 5. Other:
// 31 to 34, fixed 32: four changes, below the minimum sample size.
const fixRateChanges = [
  change(21, true, '2026-12-10T12:00:00Z'), // 12-24 12:00, fixed by the other change 31
  change(22, true, '2026-12-10T12:00:00Z'), // 12-24 12:00, reverted by the bot change 40
  change(23, true, '2026-12-10T12:00:00Z'), // 12-24 12:00
  change(24, true, '2026-12-11T09:00:00Z'), // 12-25 09:00
  change(25, true, '2026-12-10T12:00:00Z'), // 12-24 12:00
  change(31, false, '2026-12-12T12:00:00Z'), // 12-26 12:00
  change(32, false, '2026-12-10T12:00:00Z'), // 12-24 12:00, fixed by the AI-assisted change 24
  change(33, false, '2026-12-10T12:00:00Z'), // 12-24 12:00
  change(34, false, '2026-12-10T12:00:00Z'), // 12-24 12:00
  change(35, false, '2026-12-08T00:00:00Z'), // 12-22 00:00: before the window
  change(40, false, '2026-12-11T00:00:00Z', 'bot'), // bot: left out
];

const changeFixLinks = [link(31, 21), link(40, 22, 'revert'), link(24, 32)];

const facts = {
  changes: [...leadTimeChanges, ...fixRateChanges],
  deployments,
  changeFixLinks,
};

/** The facts with one more change that is not AI-assisted and not fixed. */
const withFifthOtherChange = {
  ...facts,
  changes: [...facts.changes, change(36, false, '2026-12-13T00:00:00Z')],
};

describe('aiAssistedComparison (FR-014, FR-016)', () => {
  it('compares one metric and gives no comparison group for the other when only one metric reaches the minimum sample size in both groups', () => {
    const comparison = aiAssistedComparison(facts, week);

    expect(comparison.changeLeadTime).toEqual({
      status: 'available',
      aiAssisted: { value: 6, sampleSize: 5 },
      other: { value: 5, sampleSize: 5 },
    });
    expect(comparison.followUpFixRate).toEqual({
      status: 'no_comparison_group',
      reason:
        'Fewer than 5 changes in the group of other changes count for follow-up fix rate in this period. A comparison needs at least 5 changes in each group.',
      sampleSizes: { aiAssisted: 5, other: 4 },
    });
    expect(comparisonSchema.safeParse(comparison.changeLeadTime).success).toBe(
      true,
    );
    expect(comparisonSchema.safeParse(comparison.followUpFixRate).success).toBe(
      true,
    );
  });

  it('compares both metrics when both groups reach the minimum sample size for each', () => {
    const comparison = aiAssistedComparison(withFifthOtherChange, week);

    expect(comparison.changeLeadTime.status).toBe('available');
    // AI-assisted: 21 and 22 fixed, 2 / 5. Other: 32 fixed, 1 / 5.
    expect(comparison.followUpFixRate).toEqual({
      status: 'available',
      aiAssisted: { value: 0.4, sampleSize: 5 },
      other: { value: 0.2, sampleSize: 5 },
    });
  });

  it('counts a fix whichever group opened the fixing change', () => {
    const { followUpFixRate } = aiAssistedComparison(
      withFifthOtherChange,
      week,
    );

    // 21 is fixed by a change that is not AI-assisted, 22 by a bot change,
    // and 32 by an AI-assisted change. Without them both rates would be 0.
    expect(followUpFixRate).toMatchObject({
      aiAssisted: { value: 0.4 },
      other: { value: 0.2 },
    });
  });

  it('names the AI-assisted group when only that group is below the minimum sample size', () => {
    const comparison = aiAssistedComparison(
      {
        ...withFifthOtherChange,
        changes: withFifthOtherChange.changes.filter(
          (item) => item.prNumber !== 5,
        ),
      },
      week,
    );

    expect(comparison.changeLeadTime).toEqual({
      status: 'no_comparison_group',
      reason:
        'Fewer than 5 changes in the AI-assisted group count for change lead time in this period. A comparison needs at least 5 changes in each group.',
      sampleSizes: { aiAssisted: 4, other: 5 },
    });
    expect(comparison.followUpFixRate.status).toBe('available');
  });

  it('names both groups when both are below the minimum sample size, also with no changes at all', () => {
    const comparison = aiAssistedComparison(
      { changes: [], deployments: [], changeFixLinks: [] },
      week,
    );

    expect(comparison.changeLeadTime).toEqual({
      status: 'no_comparison_group',
      reason:
        'Fewer than 5 changes in both groups count for change lead time in this period. A comparison needs at least 5 changes in each group.',
      sampleSizes: { aiAssisted: 0, other: 0 },
    });
    expect(comparison.followUpFixRate).toMatchObject({
      status: 'no_comparison_group',
      sampleSizes: { aiAssisted: 0, other: 0 },
    });
  });

  it('leaves out bot changes and counts each metric under its own attribution rule', () => {
    const comparison = aiAssistedComparison(facts, week);

    // Lead time: the bot change 16, the change 17 deployed before the window,
    // and the change 18 awaiting deployment are left out; the fix-rate
    // changes are not deployed. Fix rate: the lead-time changes are still
    // under observation, 35 ended before the window, and 40 is a bot change.
    expect(comparison.changeLeadTime).toMatchObject({
      aiAssisted: { sampleSize: 5 },
      other: { sampleSize: 5 },
    });
    expect(comparison.followUpFixRate).toMatchObject({
      sampleSizes: { aiAssisted: 5, other: 4 },
    });
  });

  it('always carries the note that the comparison shows correlation, not cause', () => {
    const available = aiAssistedComparison(withFifthOtherChange, week);
    const none = aiAssistedComparison(
      { changes: [], deployments: [], changeFixLinks: [] },
      week,
    );

    expect(CORRELATION_NOTE).toContain('correlation, not cause');
    expect(available.note).toBe(CORRELATION_NOTE);
    expect(none.note).toBe(CORRELATION_NOTE);
  });
});
