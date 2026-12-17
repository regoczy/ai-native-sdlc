import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type { AuthorType, ChangeFact } from '../facts';
import { windowEndingAt } from '../windows';
import {
  aiAssistedShare,
  aiAssistedShareDefinition,
} from './ai-assisted-share';

const asOf = new Date('2026-12-29T14:03:11Z');

/** The 7-day window: 2026-12-23 00:00 UTC to `asOf`, one bucket per day. */
const week = windowEndingAt(asOf, 7);

/** A change merged at the given time; `aiAssisted` is its marker. */
function change(
  prNumber: number,
  mergedAt: string,
  aiAssisted: boolean,
  authorType: AuthorType = 'agent',
  workflowVersion: string | null = aiAssisted ? 'v2' : null,
): ChangeFact {
  return {
    prNumber,
    openedAt: new Date('2026-11-01T00:00:00Z'),
    mergedAt: new Date(mergedAt),
    firstCommitAuthoredAt: new Date('2026-11-01T00:00:00Z'),
    mergeCommitSha: `merge-${prNumber}`,
    authorType,
    aiAssisted,
    workflowVersion,
    specRefs: [],
    firstDeploymentRunNumber: null,
  };
}

const changes = [
  change(1, '2026-12-22T23:59:59Z', true), // the day before the window
  change(2, '2026-12-23T08:00:00Z', true),
  change(3, '2026-12-23T15:00:00Z', false, 'person'),
  change(4, '2026-12-24T10:00:00Z', true, 'bot'), // bot: left out
  change(5, '2026-12-25T09:00:00Z', false, 'bot'), // bot: left out
  change(6, '2026-12-26T12:00:00Z', true, 'person', null), // label only, no version
  change(7, '2026-12-27T09:00:00Z', false, 'person'),
  change(8, '2026-12-29T09:00:00Z', true), // the day of asOf
  change(9, '2026-12-29T15:00:00Z', true), // after asOf
];

describe('aiAssistedShare (FR-007, FR-008)', () => {
  it('gives the AI-assisted non-bot changes merged in the window as a share of the non-bot changes merged in the window, with their count', () => {
    const metric = aiAssistedShare({ changes }, week);

    // In the window, without bots: 2, 3, 6, 7, 8. AI-assisted: 2, 6, 8. 3 / 5.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 0.6,
      unit: 'ratio',
      sampleSize: 5,
      sampleOf: 'changes',
      attribution: 'merge_time',
      count: 3,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('counts an AI-assisted change without a workflow version', () => {
    const withoutLabelOnly = aiAssistedShare(
      { changes: changes.filter((item) => item.prNumber !== 6) },
      week,
    );

    // Without 6: 2, 3, 7, 8 in the window; AI-assisted 2 and 8.
    expect(withoutLabelOnly).toMatchObject({ sampleSize: 4, count: 2 });
    expect(aiAssistedShare({ changes }, week).count).toBe(3);
  });

  it('leaves AI-assisted bot changes out of the share and the count', () => {
    const metric = aiAssistedShare(
      {
        changes: [...changes, change(10, '2026-12-28T10:00:00Z', true, 'bot')],
      },
      week,
    );

    expect(metric).toMatchObject({ value: 0.6, sampleSize: 5, count: 3 });
  });

  it('gives 0, not no data, when no change in the window is AI-assisted', () => {
    const metric = aiAssistedShare(
      { changes: changes.map((item) => ({ ...item, aiAssisted: false })) },
      week,
    );

    expect(metric).toMatchObject({
      status: 'ok',
      value: 0,
      sampleSize: 5,
      count: 0,
    });
  });

  it('puts each change into the daily bucket of its merge time, with the share of the bucket', () => {
    const metric = aiAssistedShare({ changes }, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 0.5, 2), // 2 AI-assisted, 3 not
      bucket('2026-12-24', null, 0), // 4 is a bot change
      bucket('2026-12-25', null, 0), // 5 is a bot change
      bucket('2026-12-26', 1, 1), // 6
      bucket('2026-12-27', 0, 1), // 7
      bucket('2026-12-28', null, 0),
      { ...bucket('2026-12-29', 1, 1), partial: true }, // 8; 9 is after asOf
    ]);
  });

  it('puts the changes into weekly buckets in the 90-day window', () => {
    const metric = aiAssistedShare({ changes }, windowEndingAt(asOf, 90));

    // Change 1 is in the 90-day window too: 4 AI-assisted of 6.
    expect(metric.value).toBeCloseTo(4 / 6, 10);
    expect(metric).toMatchObject({ sampleSize: 6, count: 4 });
    expect(metric.trend).toHaveLength(13);
    // The last bucket covers 2026-12-23 to 2026-12-29: 3 of 5.
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 0.6,
      sampleSize: 5,
      lowSample: false,
      partial: true,
    });
    // Change 1 is in the bucket before it.
    expect(metric.trend?.at(-2)).toMatchObject({ value: 1, sampleSize: 1 });
  });

  it('has no data without non-bot changes in the window, and a count of 0', () => {
    const metric = aiAssistedShare(
      { changes: [changes[0], changes[3], changes[8]] },
      week,
    );

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
      count: 0,
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and still gives the count and the bucket values', () => {
    const metric = aiAssistedShare({ changes: changes.slice(0, 4) }, week);

    // In the window, without bots: 2 and 3.
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 2,
      count: 1,
    });
    expect(metric.trend?.[0]).toMatchObject({
      value: 0.5,
      sampleSize: 2,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1', () => {
    const metric = aiAssistedShare({ changes: [changes[1]] }, week);

    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 1,
      count: 1,
    });
  });
});

describe('aiAssistedShareDefinition (FR-006, FR-008)', () => {
  it('is a project-specific metric attributed by the merge time', () => {
    const definition: MetricDefinition = aiAssistedShareDefinition;

    expect(definition.origin).toBe('project_specific');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'merge_time',
      rule: 'Merge time of the change',
    });
  });

  it('states that contributors apply the AI-assistance marker', () => {
    expect(aiAssistedShareDefinition.limitations[0]).toMatch(
      /^Contributors apply the AI-assistance marker themselves\./,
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
