import { metricSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it } from 'vitest';
import type { MetricDefinition } from '../definition';
import type { AuthorType, ChangeFact, ChangeFixLinkFact } from '../facts';
import { windowEndingAt } from '../windows';
import {
  followUpFixRate,
  followUpFixRateDefinition,
} from './follow-up-fix-rate';

const asOf = new Date('2026-12-29T14:03:11Z');

/**
 * The 7-day window: 2026-12-23 00:00 UTC to `asOf`, one bucket per day. A
 * change is in it when its observation period ends in it: merged between
 * 2026-12-09 00:00 and 2026-12-15 14:03:11 UTC.
 */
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

/** A link by which `fixing` states that it fixes or reverts `fixed`. */
function link(
  fixing: number,
  fixed: number,
  kind: ChangeFixLinkFact['kind'] = 'fixes_change',
): ChangeFixLinkFact {
  return { fixingPrNumber: fixing, fixedPrNumber: fixed, kind };
}

// The comment of each change gives the end of its observation period.
const changes = [
  change(1, '2026-12-08T23:59:59Z'), // 12-22 23:59:59: the day before the window
  change(2, '2026-12-09T08:00:00Z'), // 12-23 08:00, fixed by 20
  change(3, '2026-12-09T15:00:00Z', 'person'), // 12-23 15:00
  change(4, '2026-12-10T10:00:00Z', 'bot'), // 12-24 10:00, bot: left out although fixed by 20
  change(20, '2026-12-10T12:00:00Z', 'person'), // 12-24 12:00, fixed by 24
  change(5, '2026-12-11T09:00:00Z'), // 12-25 09:00, reverted by 21 at the end of its period
  change(6, '2026-12-12T12:00:00Z'), // 12-26 12:00, fixed by 22 one second too late
  change(7, '2026-12-13T09:00:00Z'), // 12-27 09:00, fixed by the bot change 23
  change(23, '2026-12-14T08:00:00Z', 'bot'), // bot: left out
  change(10, '2026-12-14T00:00:00Z'), // 12-28 00:00
  change(8, '2026-12-15T09:00:00Z'), // 12-29 09:00, the day of asOf; fixed by 25 after asOf
  change(9, '2026-12-15T15:00:00Z'), // 12-29 15:00: under observation, fixed by 24
  change(24, '2026-12-20T10:00:00Z'), // under observation
  change(21, '2026-12-25T09:00:00Z', 'person'), // under observation
  change(22, '2026-12-26T12:00:01Z'), // under observation, fixed by 25 after asOf
  change(26, '2026-12-28T10:00:00Z', 'bot'), // under observation, bot: left out
  change(25, '2026-12-29T15:00:00Z'), // merged after asOf
];

const changeFixLinks = [
  link(20, 2),
  link(20, 4),
  link(24, 20),
  link(21, 5, 'revert'),
  link(22, 6),
  link(23, 7, 'revert'),
  link(24, 9),
  link(25, 8),
  link(25, 22),
];

const facts = { changes, changeFixLinks };

describe('followUpFixRate (FR-012)', () => {
  it('gives the share of non-bot changes followed by a fix among those whose observation period ended in the window', () => {
    const metric = followUpFixRate(facts, week);

    // Period ended in the window, without bots: 2, 3, 20, 5, 6, 7, 10, 8.
    // Followed by a fix: 2, 20, 5, 7. 4 / 8.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 0.5,
      unit: 'ratio',
      sampleSize: 8,
      sampleOf: 'changes',
      attribution: 'observation_end',
      underObservation: { count: 4, alreadyFixed: 1 },
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('counts a fix merged at the end of the observation period, and not one merged a second later', () => {
    const atTheEnd = followUpFixRate(
      { changes: [changes[5], changes[13]], changeFixLinks },
      week,
    );
    const tooLate = followUpFixRate(
      { changes: [changes[6], changes[14]], changeFixLinks },
      week,
    );

    // 5 is reverted by 21 at 12-25 09:00; 6 is fixed by 22 at 12-26 12:00:01.
    expect(atTheEnd.trend?.[2]).toMatchObject({ value: 1, sampleSize: 1 });
    expect(tooLate.trend?.[3]).toMatchObject({ value: 0, sampleSize: 1 });
  });

  it('counts a revert, a Fixes-change line, and a fix by a bot change', () => {
    const metric = followUpFixRate(facts, week);

    // 5 is reverted by 21, 2 is fixed by 20, 7 is reverted by the bot change 23.
    expect(metric.trend?.[0]).toMatchObject({ value: 0.5, sampleSize: 2 });
    expect(metric.trend?.[2]).toMatchObject({ value: 1, sampleSize: 1 });
    expect(metric.trend?.[4]).toMatchObject({ value: 1, sampleSize: 1 });
  });

  it('leaves out bot changes, changes whose period ended before the window, changes under observation, and changes merged after asOf', () => {
    const withMore = followUpFixRate(
      {
        changes: [
          ...changes,
          change(30, '2026-12-12T10:00:00Z', 'bot'), // ends in the window
          change(31, '2026-12-29T14:03:12Z'), // one second after asOf
        ],
        changeFixLinks: [...changeFixLinks, link(31, 24)],
      },
      week,
    );

    // 1 ended before the window; 9, 24, 21, 22 are under observation, and 9
    // already has a fix. 31 is merged after asOf but within the period of 24,
    // so only the asOf rule keeps its fix of 24 out of alreadyFixed.
    expect(withMore).toMatchObject({
      value: 0.5,
      sampleSize: 8,
      underObservation: { count: 4, alreadyFixed: 1 },
    });
  });

  it('counts the non-bot changes under observation at asOf and those of them that already have a fix, whatever the length of the window', () => {
    const shortWindow = followUpFixRate(facts, week);
    const longWindow = followUpFixRate(facts, windowEndingAt(asOf, 90));

    // 9, 24, 21, 22; 26 is a bot change and 25 is merged after asOf. 9 is
    // fixed by 24; the fix of 22 by 25 comes after asOf.
    expect(shortWindow.underObservation).toEqual({
      count: 4,
      alreadyFixed: 1,
    });
    expect(longWindow.underObservation).toEqual({
      count: 4,
      alreadyFixed: 1,
    });
  });

  it('ends the observation period of a change at its merge time plus 14 days, also at asOf', () => {
    const endsAtAsOf = change(40, '2026-12-15T14:03:11Z');
    const metric = followUpFixRate(
      { changes: [endsAtAsOf], changeFixLinks: [] },
      week,
    );

    expect(metric).toMatchObject({
      sampleSize: 1,
      underObservation: { count: 0, alreadyFixed: 0 },
    });
  });

  it('puts each change into the daily bucket of the end of its observation period, with the rate of the bucket', () => {
    const metric = followUpFixRate(facts, week);

    expect(metric.trend).toEqual([
      bucket('2026-12-23', 0.5, 2), // 2 fixed, 3 not
      bucket('2026-12-24', 1, 1), // 20 fixed; 4 is a bot change
      bucket('2026-12-25', 1, 1), // 5 reverted
      bucket('2026-12-26', 0, 1), // 6: the fix came too late
      bucket('2026-12-27', 1, 1), // 7 reverted
      bucket('2026-12-28', 0, 1), // 10
      { ...bucket('2026-12-29', 0, 1), partial: true }, // 8; 9 ends after asOf
    ]);
  });

  it('puts the changes into weekly buckets in the 90-day window', () => {
    const metric = followUpFixRate(facts, windowEndingAt(asOf, 90));

    // Change 1 is in the 90-day window too, without a fix: 4 of 9.
    expect(metric.value).toBeCloseTo(4 / 9, 10);
    expect(metric).toMatchObject({ sampleSize: 9 });
    expect(metric.trend).toHaveLength(13);
    expect(metric.trend?.at(-1)).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      value: 0.5,
      sampleSize: 8,
      lowSample: false,
      partial: true,
    });
    // Change 1 is in the bucket before it.
    expect(metric.trend?.at(-2)).toMatchObject({ value: 0, sampleSize: 1 });
  });

  it('has no data when no observation period ended in the window, and still gives the changes under observation', () => {
    const metric = followUpFixRate(
      {
        changes: changes.filter((item) =>
          [1, 9, 24, 21, 22, 25].includes(item.prNumber),
        ),
        changeFixLinks,
      },
      week,
    );

    expect(metric).toMatchObject({
      status: 'no_data',
      value: null,
      sampleSize: 0,
      underObservation: { count: 4, alreadyFixed: 1 },
    });
    expect(metric.trend?.every((item) => item.value === null)).toBe(true);
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('has insufficient data with a sample of 1 to 4, and still gives the bucket values', () => {
    const metric = followUpFixRate(
      { changes: changes.slice(0, 5), changeFixLinks },
      week,
    );

    // In the sample: 2, 3, 20; 2 is fixed by 20, and 24, which fixes 20, is
    // not among the changes.
    expect(metric).toMatchObject({
      status: 'insufficient_data',
      value: null,
      sampleSize: 3,
      underObservation: { count: 0, alreadyFixed: 0 },
    });
    expect(metric.trend?.[0]).toMatchObject({
      value: 0.5,
      sampleSize: 2,
      lowSample: true,
    });
    expect(metricSchema.safeParse(metric).success).toBe(true);
  });

  it('restricts the counted changes and those under observation to a group, and still counts a fix from outside the group', () => {
    const metric = followUpFixRate(
      facts,
      week,
      (item) => item.authorType === 'agent',
    );

    // Agent changes whose period ended in the window: 2, 5, 6, 7, 10, 8.
    // Followed by a fix: 2 (by the person change 20), 5 (reverted by the
    // person change 21), 7 (reverted by the bot change 23). 3 / 6. Under
    // observation: 9, 24, 22; 9 already has a fix.
    expect(metric).toMatchObject({
      status: 'ok',
      value: 0.5,
      sampleSize: 6,
      underObservation: { count: 3, alreadyFixed: 1 },
    });
  });
});

describe('followUpFixRateDefinition (FR-006, FR-012)', () => {
  it('is a project-specific metric attributed by the end of the observation period', () => {
    const definition: MetricDefinition = followUpFixRateDefinition;

    expect(definition.origin).toBe('project_specific');
    expect(definition.minSampleSize).toBe(5);
    expect(definition.attribution).toEqual({
      basis: 'observation_end',
      rule: 'End of the observation period: merge time of the change plus 14 days',
    });
  });

  it('states the 14-day lag of research.md R10', () => {
    expect(followUpFixRateDefinition.limitations[0]).toMatch(
      /^The metric lags the others by 14 days/,
    );
  });

  it('states that changes under observation are never part of the rate', () => {
    expect(followUpFixRateDefinition.calculation).toContain(
      'Changes whose observation period has not ended are never part of the rate',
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
