import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type {
  AiReviewRoundFact,
  AuthorType,
  ChangeFact,
  FindingSeverity,
  RecordStatus,
  ReviewFindingFact,
} from '../facts';
import { windowEndingAt } from '../windows';
import {
  aiReviewFindings,
  aiReviewFindingsDefinition,
} from './ai-review-findings';

const asOf = new Date('2026-12-29T14:03:11Z');

/** The 7-day window: 2026-12-23 00:00 UTC to `asOf`, one bucket per day. */
const week = windowEndingAt(asOf, 7);

/** A change merged at the given time. */
function change(
  prNumber: number,
  mergedAt: string,
  authorType: AuthorType = 'agent',
): ChangeFact {
  return {
    prNumber,
    openedAt: new Date('2026-11-01T00:00:00Z'),
    mergedAt: new Date(mergedAt),
    firstCommitAuthoredAt: new Date('2026-11-01T00:00:00Z'),
    mergeCommitSha: `merge-${prNumber}`,
    authorType,
    aiAssisted: true,
    workflowVersion: 'v2',
    specRefs: [],
    firstDeploymentRunNumber: null,
  };
}

/** An AI review round of a change on the given commit. */
function round(
  prNumber: number,
  commitSha: string,
  resultStatus: RecordStatus = 'valid',
): AiReviewRoundFact {
  return {
    prNumber,
    commitSha,
    firstSubmittedAt: new Date('2026-11-02T00:00:00Z'),
    resultStatus,
  };
}

/** An AI finding of the round on the given commit. */
function aiFinding(
  prNumber: number,
  commitSha: string,
  severity: FindingSeverity | null,
): ReviewFindingFact {
  return {
    prNumber,
    source: 'ai',
    commitSha,
    severity,
    attachedToLine: true,
    raisedAt: new Date('2026-11-02T00:00:00Z'),
  };
}

/** A human finding on the given commit. */
function humanFinding(prNumber: number, commitSha: string): ReviewFindingFact {
  return {
    prNumber,
    source: 'human',
    commitSha,
    severity: null,
    attachedToLine: true,
    raisedAt: new Date('2026-11-03T00:00:00Z'),
  };
}

const changes = [
  change(1, '2026-12-22T23:59:59Z'), // the day before the window
  change(2, '2026-12-23T08:00:00Z'), // two rounds
  change(3, '2026-12-23T15:00:00Z'), // no AI finding
  change(4, '2026-12-24T10:00:00Z', 'bot'), // bot: left out
  change(5, '2026-12-25T09:00:00Z', 'person'), // no round: not reviewed
  change(6, '2026-12-26T12:00:00Z'), // a missing result block: incomplete
  change(7, '2026-12-27T09:00:00Z'), // an invalid result block: incomplete
  change(8, '2026-12-27T18:00:00Z', 'person'),
  change(9, '2026-12-28T10:00:00Z'),
  change(10, '2026-12-29T09:00:00Z'), // the day of asOf
  change(11, '2026-12-29T15:00:00Z'), // after asOf
];

const aiReviewRounds = [
  round(1, 'c1'),
  round(2, 'c2a'),
  round(2, 'c2b'),
  round(3, 'c3'),
  round(4, 'c4'),
  round(6, 'c6a'),
  round(6, 'c6b', 'missing'),
  round(7, 'c7', 'invalid'),
  round(8, 'c8'),
  round(9, 'c9'),
  round(10, 'c10'),
  round(11, 'c11'),
];

const reviewFindings = [
  aiFinding(1, 'c1', 'low'),
  aiFinding(2, 'c2a', 'high'),
  aiFinding(2, 'c2a', 'low'),
  aiFinding(2, 'c2b', 'medium'),
  humanFinding(3, 'c3'), // a human finding: not counted
  aiFinding(4, 'c4', 'high'),
  aiFinding(4, 'c4', 'high'),
  aiFinding(6, 'c6a', 'high'),
  aiFinding(8, 'c8', null),
  aiFinding(8, 'c8', 'low'),
  aiFinding(9, 'c9', 'medium'),
  aiFinding(9, 'c9', null),
  aiFinding(9, 'c9', 'high'),
  aiFinding(9, 'c9', 'high'),
  humanFinding(9, 'c9'), // a human finding: not counted
  aiFinding(10, 'c10', 'low'),
  aiFinding(11, 'c11', 'high'),
];

const facts = { changes, aiReviewRounds, reviewFindings };

describe('aiReviewFindings (FR-009)', () => {
  it('gives the mean number of AI findings per reviewed change merged in the window, with the findings by severity', () => {
    const metric = aiReviewFindings(facts, week);

    // Sample: 2 (3 findings), 3 (0), 8 (2), 9 (4), 10 (1). 10 / 5 = 2.
    // high: 2, 9, 9; medium: 2, 9; low: 2, 8, 10; unspecified: 8, 9.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 2,
      unit: 'per_change',
      sampleSize: 5,
      sampleOf: 'changes',
      attribution: 'merge_time',
      bySeverity: { high: 3, medium: 2, low: 3, unspecified: 2 },
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('adds up the findings of all rounds of a change', () => {
    const onlyChange2 = aiReviewFindings(
      {
        ...facts,
        changes: [2, 3, 8, 9, 10].map((prNumber) =>
          change(prNumber, '2026-12-28T10:00:00Z'),
        ),
        reviewFindings: reviewFindings.filter((item) => item.prNumber === 2),
      },
      week,
    );

    // Change 2 has 2 findings on c2a and 1 on c2b; the others have none here.
    expect(onlyChange2).toMatchObject({
      value: 3 / 5,
      bySeverity: { high: 1, medium: 1, low: 1, unspecified: 0 },
    });
  });

  it('leaves out a change with incomplete AI review data, and its findings of the valid rounds', () => {
    const allComplete = aiReviewFindings(
      {
        ...facts,
        aiReviewRounds: aiReviewRounds.map((item) => ({
          ...item,
          resultStatus: 'valid' as const,
        })),
      },
      week,
    );

    // With every round valid, 6 (1 finding) and 7 (0) join the sample: 11 / 7.
    expect(allComplete.sampleSize).toBe(7);
    expect(allComplete.value).toBeCloseTo(11 / 7, 10);
    expect(allComplete.bySeverity.high).toBe(4);
    // As collected, neither 6 nor 7 is in the sample.
    expect(aiReviewFindings(facts, week)).toMatchObject({
      sampleSize: 5,
      bySeverity: { high: 3 },
    });
  });

  it('leaves out bot changes and changes without a round', () => {
    const metric = aiReviewFindings(
      {
        ...facts,
        reviewFindings: [
          ...reviewFindings,
          aiFinding(5, 'c5', 'high'), // no round of change 5
        ],
      },
      week,
    );

    // Change 4 is a bot change with 2 high findings; change 5 has no round.
    expect(metric).toMatchObject({
      value: 2,
      sampleSize: 5,
      bySeverity: { high: 3 },
    });
  });

  it('gives 0, not no data, when no reviewed change has an AI finding', () => {
    const metric = aiReviewFindings(
      {
        ...facts,
        reviewFindings: reviewFindings.filter(
          (item) => item.source === 'human',
        ),
      },
      week,
    );

    expect(metric).toMatchObject({
      status: 'ok',
      value: 0,
      sampleSize: 5,
      bySeverity: { high: 0, medium: 0, low: 0, unspecified: 0 },
    });
  });

  it('puts each change into the daily bucket of its merge time, with the mean of the bucket', () => {
    const metric = aiReviewFindings(facts, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 1.5, 2), // 2 (3 findings) and 3 (0)
      bucket('2026-12-24', null, 0), // 4 is a bot change
      bucket('2026-12-25', null, 0), // 5 has no round
      bucket('2026-12-26', null, 0), // 6 has incomplete data
      bucket('2026-12-27', 2, 1), // 8; 7 has incomplete data
      bucket('2026-12-28', 4, 1), // 9
      { ...bucket('2026-12-29', 1, 1), partial: true }, // 10; 11 is after asOf
    ]);
  });

  it('puts the changes into weekly buckets in the 90-day window', () => {
    const metric = aiReviewFindings(facts, windowEndingAt(asOf, 90));

    // Change 1 (1 finding) is in the 90-day window too: 11 / 6.
    expect(metric.value).toBeCloseTo(11 / 6, 10);
    expect(metric).toMatchObject({
      sampleSize: 6,
      bySeverity: { high: 3, medium: 2, low: 4, unspecified: 2 },
    });
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29: 10 / 5.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 2,
      sampleSize: 5,
      lowSample: false,
      partial: true,
    });
    // Change 1 is in the bucket before it.
    expect(metric.trend?.at(-2)).toMatchObject({ value: 1, sampleSize: 1 });
  });

  it('has no data without a reviewed change with complete data in the window, and all severity counts 0', () => {
    const metric = aiReviewFindings(
      {
        ...facts,
        changes: changes.filter((item) =>
          [1, 4, 5, 6, 7, 11].includes(item.prNumber),
        ),
      },
      week,
    );

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
      bySeverity: { high: 0, medium: 0, low: 0, unspecified: 0 },
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and still gives the severity counts and the bucket values', () => {
    const metric = aiReviewFindings(
      { ...facts, changes: changes.slice(0, 4) },
      week,
    );

    // In the sample: 2 and 3.
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 2,
      bySeverity: { high: 1, medium: 1, low: 1, unspecified: 0 },
    });
    expect(metric.trend?.[0]).toMatchObject({
      value: 1.5,
      sampleSize: 2,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });
});

describe('aiReviewFindingsDefinition (FR-006, FR-009)', () => {
  it('is a project-specific metric attributed by the merge time', () => {
    const definition: MetricDefinition = aiReviewFindingsDefinition;

    expect(definition.origin).toBe('project_specific');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'merge_time',
      rule: 'Merge time of the change',
    });
  });

  it('states the limitations of the AI review counting rules', () => {
    const limitations = aiReviewFindingsDefinition.limitations.join(' ');

    expect(limitations).toMatch(
      /raises again in a later round is counted again/,
    );
    expect(limitations).toMatch(/model, its effort, and its prompt/);
    expect(limitations).toMatch(
      /without a workflow version.*the merge date of ADR-0009 is the boundary/,
    );
    expect(limitations).toMatch(/crafted pull request/);
  });

  it('states that changes with incomplete AI review data are left out', () => {
    expect(aiReviewFindingsDefinition.countedEvents).toMatch(
      /incomplete AI review data: it is left out/,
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
