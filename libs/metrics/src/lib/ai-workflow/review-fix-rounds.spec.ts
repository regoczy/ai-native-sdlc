import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type {
  AiReviewRoundFact,
  AuthorType,
  ChangeFact,
  RecordStatus,
} from '../facts';
import { windowEndingAt } from '../windows';
import {
  reviewFixRounds,
  reviewFixRoundsDefinition,
} from './review-fix-rounds';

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

/** The given number of AI review rounds of a change, one per commit. */
function rounds(
  prNumber: number,
  count: number,
  resultStatus: RecordStatus = 'valid',
): AiReviewRoundFact[] {
  return Array.from({ length: count }, (_, index) => ({
    prNumber,
    commitSha: `c${prNumber}-${index + 1}`,
    firstSubmittedAt: new Date('2026-11-02T00:00:00Z'),
    resultStatus,
  }));
}

const changes = [
  change(1, '2026-12-22T23:59:59Z'), // the day before the window
  change(2, '2026-12-23T08:00:00Z'),
  change(3, '2026-12-23T15:00:00Z'),
  change(4, '2026-12-24T10:00:00Z', 'bot'), // bot: left out
  change(5, '2026-12-25T09:00:00Z', 'person'), // no round: not reviewed
  change(6, '2026-12-26T12:00:00Z'), // a missing result block: counted
  change(7, '2026-12-27T09:00:00Z'), // an invalid result block: counted
  change(8, '2026-12-27T18:00:00Z', 'person'),
  change(9, '2026-12-28T10:00:00Z'), // the maximum in the window
  change(10, '2026-12-29T09:00:00Z'), // the day of asOf
  change(11, '2026-12-29T15:00:00Z'), // after asOf
];

const aiReviewRounds = [
  ...rounds(1, 1),
  ...rounds(2, 3),
  ...rounds(3, 1),
  ...rounds(4, 5),
  ...rounds(6, 1),
  ...rounds(6, 1, 'missing').map((item) => ({ ...item, commitSha: 'c6-2' })),
  ...rounds(7, 1, 'invalid'),
  ...rounds(8, 1),
  ...rounds(9, 4),
  ...rounds(10, 2),
  ...rounds(11, 6),
];

const facts = { changes, aiReviewRounds };

describe('reviewFixRounds (FR-010)', () => {
  it('gives the mean and the maximum number of rounds per reviewed change merged in the window', () => {
    const metric = reviewFixRounds(facts, week);

    // Sample: 2 (3), 3 (1), 6 (2), 7 (1), 8 (1), 9 (4), 10 (2). 14 / 7 = 2.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 2,
      unit: 'per_change',
      sampleSize: 7,
      sampleOf: 'changes',
      attribution: 'merge_time',
      max: 4,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('counts the rounds of a change with incomplete AI review data', () => {
    const metric = reviewFixRounds(
      { ...facts, changes: changes.filter((item) => item.prNumber === 6) },
      week,
    );

    // Change 6 has a valid round and a round with a missing result block.
    expect(metric).toMatchObject({ sampleSize: 1, max: 2 });
    expect(metric.trend?.[3]).toMatchObject({ value: 2, sampleSize: 1 });
  });

  it('leaves out bot changes, changes without a round, and changes merged outside the window', () => {
    const metric = reviewFixRounds(facts, week);

    // Bot change 4 has 5 rounds and change 11, merged after asOf, has 6;
    // neither raises the maximum above the 4 of change 9.
    expect(metric).toMatchObject({ sampleSize: 7, max: 4 });
    expect(
      reviewFixRounds(
        { ...facts, aiReviewRounds: [...aiReviewRounds, ...rounds(5, 9)] },
        week,
      ),
    ).toMatchObject({ sampleSize: 8, max: 9 });
  });

  it('puts each change into the daily bucket of its merge time, with the mean of the bucket', () => {
    const metric = reviewFixRounds(facts, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 2, 2), // 2 (3 rounds) and 3 (1)
      bucket('2026-12-24', null, 0), // 4 is a bot change
      bucket('2026-12-25', null, 0), // 5 has no round
      bucket('2026-12-26', 2, 1), // 6
      bucket('2026-12-27', 1, 2), // 7 (1) and 8 (1)
      bucket('2026-12-28', 4, 1), // 9
      { ...bucket('2026-12-29', 2, 1), partial: true }, // 10; 11 is after asOf
    ]);
  });

  it('puts the changes into weekly buckets in the 90-day window', () => {
    const metric = reviewFixRounds(facts, windowEndingAt(asOf, 90));

    // Change 1 (1 round) is in the 90-day window too: 15 / 8.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 15 / 8,
      sampleSize: 8,
      max: 4,
    });
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29: 14 / 7.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 2,
      sampleSize: 7,
      lowSample: false,
      partial: true,
    });
    // Change 1 is in the bucket before it.
    expect(metric.trend?.at(-2)).toMatchObject({ value: 1, sampleSize: 1 });
  });

  it('has no data and no maximum without a reviewed change in the window', () => {
    const metric = reviewFixRounds(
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
      max: null,
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and still gives the maximum and the bucket values', () => {
    const metric = reviewFixRounds(
      { ...facts, changes: changes.slice(0, 4) },
      week,
    );

    // In the sample: 2 (3 rounds) and 3 (1).
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 2,
      max: 3,
    });
    expect(metric.trend?.[0]).toMatchObject({
      value: 2,
      sampleSize: 2,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });
});

describe('reviewFixRoundsDefinition (FR-006, FR-010)', () => {
  it('is a project-specific metric attributed by the merge time', () => {
    const definition: MetricDefinition = reviewFixRoundsDefinition;

    expect(definition.origin).toBe('project_specific');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'merge_time',
      rule: 'Merge time of the change',
    });
  });

  it('states the limitation of a change of the AI reviewer', () => {
    const limitations = reviewFixRoundsDefinition.limitations.join(' ');

    expect(limitations).toMatch(/model, its effort, and its prompt/);
    expect(limitations).toMatch(/every finding that is fixed adds a round/);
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
