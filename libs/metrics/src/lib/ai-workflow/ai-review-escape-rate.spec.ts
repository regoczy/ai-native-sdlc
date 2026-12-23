import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type {
  AiReviewRoundFact,
  AuthorType,
  ChangeFact,
  RecordStatus,
  ReviewFindingFact,
} from '../facts';
import { windowEndingAt } from '../windows';
import {
  aiReviewEscapeRate,
  aiReviewEscapeRateDefinition,
} from './ai-review-escape-rate';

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

/** An AI review round of a change on the given commit, first submitted at the given time. */
function round(
  prNumber: number,
  commitSha: string,
  firstSubmittedAt: string,
  resultStatus: RecordStatus = 'valid',
): AiReviewRoundFact {
  return {
    prNumber,
    commitSha,
    firstSubmittedAt: new Date(firstSubmittedAt),
    resultStatus,
  };
}

/** A human finding on the given commit, raised at the given time. */
function humanFinding(
  prNumber: number,
  commitSha: string | null,
  raisedAt: string,
): ReviewFindingFact {
  return {
    prNumber,
    source: 'human',
    commitSha,
    severity: null,
    attachedToLine: true,
    raisedAt: new Date(raisedAt),
  };
}

/** An AI finding of the round on the given commit, raised at the given time. */
function aiFinding(
  prNumber: number,
  commitSha: string,
  raisedAt: string,
): ReviewFindingFact {
  return {
    prNumber,
    source: 'ai',
    commitSha,
    severity: 'high',
    attachedToLine: true,
    raisedAt: new Date(raisedAt),
  };
}

const changes = [
  change(1, '2026-12-22T23:59:59Z'), // the day before the window
  change(2, '2026-12-23T08:00:00Z'), // escaped, then a later round
  change(3, '2026-12-23T15:00:00Z'), // human findings that are not escaped
  change(4, '2026-12-24T10:00:00Z', 'bot'), // bot: left out
  change(5, '2026-12-25T09:00:00Z', 'person'), // no round: not reviewed
  change(6, '2026-12-26T12:00:00Z'), // two escaped findings, a missing result block
  change(7, '2026-12-27T09:00:00Z'), // raised at the time of the AI review
  change(8, '2026-12-27T18:00:00Z', 'person'),
  change(9, '2026-12-28T10:00:00Z'), // no human finding
  change(10, '2026-12-29T09:00:00Z'), // the day of asOf
  change(11, '2026-12-29T15:00:00Z'), // after asOf
];

const aiReviewRounds = [
  round(1, 'c1-1', '2026-12-18T10:00:00Z'),
  round(2, 'c2-1', '2026-12-20T10:00:00Z'),
  round(2, 'c2-2', '2026-12-20T14:00:00Z'), // the round after the fix
  round(3, 'c3-1', '2026-12-20T10:00:00Z'),
  round(4, 'c4-1', '2026-12-20T10:00:00Z'),
  round(6, 'c6-1', '2026-12-21T10:00:00Z', 'missing'),
  round(7, 'c7-1', '2026-12-22T10:00:00Z'),
  round(8, 'c8-1', '2026-12-22T10:00:00Z'),
  round(9, 'c9-1', '2026-12-23T10:00:00Z'),
  round(10, 'c10-1', '2026-12-24T10:00:00Z'),
  round(11, 'c11-1', '2026-12-24T10:00:00Z'),
];

const reviewFindings = [
  humanFinding(1, 'c1-1', '2026-12-18T11:00:00Z'), // escaped
  humanFinding(2, 'c2-1', '2026-12-20T12:00:00Z'), // escaped
  aiFinding(2, 'c2-1', '2026-12-20T10:00:00Z'), // an AI finding: never escaped
  humanFinding(3, 'c3-1', '2026-12-20T09:00:00Z'), // before the AI review
  humanFinding(3, null, '2026-12-20T12:00:00Z'), // commit no longer reported
  humanFinding(3, 'c3-0', '2026-12-20T12:00:00Z'), // a commit without a round
  humanFinding(4, 'c4-1', '2026-12-20T12:00:00Z'), // escaped, but a bot change
  humanFinding(5, 'c5-1', '2026-12-21T12:00:00Z'), // no round
  humanFinding(6, 'c6-1', '2026-12-21T11:00:00Z'), // escaped
  humanFinding(6, 'c6-1', '2026-12-21T11:00:00Z'), // escaped, same review
  humanFinding(7, 'c7-1', '2026-12-22T10:00:00Z'), // at the time of the AI review
  humanFinding(8, 'c8-1', '2026-12-22T12:00:00Z'), // escaped
  humanFinding(10, 'c10-1', '2026-12-24T11:00:00Z'), // escaped
  humanFinding(11, 'c11-1', '2026-12-24T11:00:00Z'), // escaped, merged after asOf
];

const facts = { changes, aiReviewRounds, reviewFindings };

describe('aiReviewEscapeRate (FR-011)', () => {
  it('gives the share of reviewed changes with an escaped finding and the number of escaped findings', () => {
    const metric = aiReviewEscapeRate(facts, week);

    // Sample: 2, 3, 6, 7, 8, 9, 10. With an escaped finding: 2 (1), 6 (2),
    // 8 (1), 10 (1). 4 / 7, and 5 escaped findings.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 4 / 7,
      unit: 'ratio',
      sampleSize: 7,
      sampleOf: 'changes',
      attribution: 'merge_time',
      findingCount: 5,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('keeps an escaped finding escaped when a later AI review round follows it', () => {
    const onlyChange2 = {
      ...facts,
      changes: changes.filter((item) => item.prNumber === 2),
    };
    const withoutLaterRound = {
      ...onlyChange2,
      aiReviewRounds: aiReviewRounds.filter(
        (item) => item.commitSha !== 'c2-2',
      ),
    };

    // The finding on c2-1 is fixed in c2-2, which the AI reviewer reviewed
    // later; the finding stays escaped, with or without that round.
    const expected = { sampleSize: 1, findingCount: 1 };
    expect(aiReviewEscapeRate(onlyChange2, week)).toMatchObject(expected);
    expect(aiReviewEscapeRate(withoutLaterRound, week)).toMatchObject(expected);
    expect(aiReviewEscapeRate(onlyChange2, week).trend?.[0]).toMatchObject({
      value: 1,
      sampleSize: 1,
    });
  });

  it('does not count a human finding raised before or at the first AI review of its commit, on a commit without a round, or without a commit', () => {
    const metric = aiReviewEscapeRate(
      {
        ...facts,
        changes: changes.filter((item) => [3, 7].includes(item.prNumber)),
      },
      week,
    );

    expect(metric).toMatchObject({ sampleSize: 2, findingCount: 0 });
    expect(metric.trend?.[0]).toMatchObject({ value: 0, sampleSize: 1 });
    expect(metric.trend?.[4]).toMatchObject({ value: 0, sampleSize: 1 });
  });

  it('keeps a change with incomplete AI review data in the sample', () => {
    const metric = aiReviewEscapeRate(
      { ...facts, changes: changes.filter((item) => item.prNumber === 6) },
      week,
    );

    // The round of change 6 has a missing result block; both findings on it
    // are escaped.
    expect(metric).toMatchObject({ sampleSize: 1, findingCount: 2 });
    expect(metric.trend?.[3]).toMatchObject({ value: 1, sampleSize: 1 });
  });

  it('leaves out bot changes, changes without a round, and changes merged outside the window', () => {
    const metric = aiReviewEscapeRate(facts, week);

    // The escaped findings of bot change 4 and of change 11, merged after
    // asOf, are not counted; change 5 has no round.
    expect(metric).toMatchObject({ sampleSize: 7, findingCount: 5 });
    expect(
      aiReviewEscapeRate(
        {
          ...facts,
          aiReviewRounds: [
            ...aiReviewRounds,
            round(5, 'c5-1', '2026-12-21T10:00:00Z'),
          ],
        },
        week,
      ),
    ).toMatchObject({ value: 5 / 8, sampleSize: 8, findingCount: 6 });
  });

  it('puts each change into the daily bucket of its merge time, with the rate of the bucket', () => {
    const metric = aiReviewEscapeRate(facts, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 1 / 2, 2), // 2 (escaped) and 3
      bucket('2026-12-24', null, 0), // 4 is a bot change
      bucket('2026-12-25', null, 0), // 5 has no round
      bucket('2026-12-26', 1, 1), // 6
      bucket('2026-12-27', 1 / 2, 2), // 7 and 8 (escaped)
      bucket('2026-12-28', 0, 1), // 9
      { ...bucket('2026-12-29', 1, 1), partial: true }, // 10; 11 is after asOf
    ]);
  });

  it('puts the changes into weekly buckets in the 90-day window', () => {
    const metric = aiReviewEscapeRate(facts, windowEndingAt(asOf, 90));

    // Change 1, with one escaped finding, is in the 90-day window too.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 5 / 8,
      sampleSize: 8,
      findingCount: 6,
    });
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29: 4 / 7.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 4 / 7,
      sampleSize: 7,
      lowSample: false,
      partial: true,
    });
    // Change 1 is in the bucket before it.
    expect(metric.trend?.at(-2)).toMatchObject({ value: 1, sampleSize: 1 });
  });

  it('has no data and no escaped findings without a reviewed change in the window', () => {
    const metric = aiReviewEscapeRate(
      {
        ...facts,
        changes: changes.filter((item) =>
          [1, 4, 5, 11].includes(item.prNumber),
        ),
      },
      week,
    );

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
      findingCount: 0,
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and still gives the number of escaped findings and the bucket values', () => {
    const metric = aiReviewEscapeRate(
      { ...facts, changes: changes.slice(0, 4) },
      week,
    );

    // In the sample: 2 (1 escaped finding) and 3.
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 2,
      findingCount: 1,
    });
    expect(metric.trend?.[0]).toMatchObject({
      value: 1 / 2,
      sampleSize: 2,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });
});

describe('aiReviewEscapeRateDefinition (FR-006, FR-011)', () => {
  it('is a project-specific metric attributed by the merge time', () => {
    const definition: MetricDefinition = aiReviewEscapeRateDefinition;

    expect(definition.origin).toBe('project_specific');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'merge_time',
      rule: 'Merge time of the change',
    });
  });

  it('states the rule of an escaped finding', () => {
    const { calculation } = aiReviewEscapeRateDefinition;

    expect(calculation).toMatch(
      /by a person who is an owner, a member, or a collaborator of the repository/,
    );
    expect(calculation).toMatch(/review of any other account is not counted/);
    expect(calculation).toMatch(/already reviewed at that time/);
    expect(calculation).toMatch(/first AI review of that commit decides/);
    expect(calculation).toMatch(/the finding stays escaped/);
    expect(calculation).toMatch(/Only escaped findings count/);
  });

  it('states the limitations of research.md R18', () => {
    const limitations = aiReviewEscapeRateDefinition.limitations.join(' ');

    expect(limitations).toMatch(/dismissed review/);
    expect(limitations).toMatch(
      /current association of the person, not the one at the time of the review/,
    );
    expect(limitations).toMatch(/before the AI review of that commit/);
    expect(limitations).toMatch(/no longer reports a commit/);
    expect(limitations).toMatch(/model, its effort, and its prompt/);
    expect(limitations).toMatch(
      /without a workflow version.*the merge date of ADR-0009 is the boundary/,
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
