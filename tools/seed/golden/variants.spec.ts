import { describe, expect, it } from 'vitest';
import { buildBaseDataset, type GoldenDataset } from './base';
import {
  buildMixedDataset,
  buildStaleDataset,
  MIXED_OTHER_CHANGES,
} from './variants';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const LOAD_DAY = new Date('2026-12-14T00:00:00.000Z');
const LOAD_TIME = new Date('2026-12-14T09:30:00.000Z');
/** The default refresh interval of the API (`COLLECT_INTERVAL_MINUTES`). */
const DEFAULT_REFRESH_INTERVAL_MINUTES = 60;
const MIN_SAMPLE_SIZE = 5;

const base = buildBaseDataset(LOAD_TIME);

/** The day offset of `time` from the load day: 0 is the load day, -1 the day before. */
function dayOffset(time: Date): number {
  return Math.floor((time.getTime() - LOAD_DAY.getTime()) / DAY_MS);
}

/**
 * The non-bot changes in the sample of each comparison metric for a window of
 * `days` days that ends on the load day (data-model.md "Metric inputs").
 */
function comparisonSamples(data: GoldenDataset, days: number) {
  const inWindow = (offset: number): boolean => offset > -days && offset < 0;
  const deployedAt = new Map(
    data.deployments.map((d) => [d.runNumber, d.deployedAt]),
  );
  const nonBot = data.changes.filter((change) => change.authorType !== 'bot');
  return {
    changeLeadTime: nonBot.filter((change) => {
      const deployed =
        change.firstDeploymentRunNumber === null
          ? undefined
          : deployedAt.get(change.firstDeploymentRunNumber);
      return deployed !== undefined && inWindow(dayOffset(deployed));
    }),
    followUpFixRate: nonBot.filter((change) =>
      inWindow(dayOffset(change.mergedAt) + 14),
    ),
  };
}

/** The sizes of the AI-assisted and the other group of a sample. */
function groupSizes(sample: GoldenDataset['changes']) {
  const aiAssisted = sample.filter((change) => change.aiAssisted).length;
  return { aiAssisted, other: sample.length - aiAssisted };
}

/** `data` with every `Date` written as milliseconds since the epoch. */
function withTimesAsNumbers(data: GoldenDataset): unknown {
  return JSON.parse(
    JSON.stringify(data, function (key, value: unknown) {
      const original: unknown = (this as Record<string, unknown>)[key];
      return original instanceof Date ? original.getTime() : value;
    }),
  );
}

describe('golden dataset variant mixed', () => {
  const mixed = buildMixedDataset(LOAD_TIME);

  it('changes only the AI assistance of the named changes of base', () => {
    const { changes, ...otherTables } = mixed;
    const { changes: baseChanges, ...baseOtherTables } = base;
    expect(otherTables).toEqual(baseOtherTables);
    expect(changes).toHaveLength(baseChanges.length);
    changes.forEach((change, index) => {
      const original = baseChanges[index];
      if (MIXED_OTHER_CHANGES.includes(change.prNumber)) {
        expect(original.aiAssisted).toBe(true);
        expect(change).toEqual({
          ...original,
          authorType: 'person',
          aiAssisted: false,
          workflowVersion: null,
        });
      } else {
        expect(change).toEqual(original);
      }
    });
  });

  it.each([30, 90])(
    'has both comparison groups at the minimum sample size in both comparison metrics in the %i-day window',
    (days) => {
      const samples = comparisonSamples(mixed, days);
      for (const sample of [samples.changeLeadTime, samples.followUpFixRate]) {
        const sizes = groupSizes(sample);
        expect(sizes.other).toBeGreaterThanOrEqual(MIN_SAMPLE_SIZE);
        expect(sizes.aiAssisted).toBeGreaterThanOrEqual(MIN_SAMPLE_SIZE);
      }
    },
  );

  it.each([
    [30, 'changeLeadTime', [115, 116, 119, 121, 124], 13],
    [90, 'changeLeadTime', [103, 110, 115, 116, 119, 121, 124], 21],
    [30, 'followUpFixRate', [110, 115, 116, 119, 121], 8],
    [90, 'followUpFixRate', [103, 110, 115, 116, 119, 121], 14],
  ] as const)(
    'has the groups of README.md in the %i-day window of %s',
    (days, metric, other, aiAssisted) => {
      const sample = comparisonSamples(mixed, days)[metric];
      expect(
        sample
          .filter((change) => !change.aiAssisted)
          .map((change) => change.prNumber),
      ).toEqual(other);
      expect(groupSizes(sample).aiAssisted).toBe(aiAssisted);
    },
  );

  it('has no comparison group in the 7-day window', () => {
    const samples = comparisonSamples(mixed, 7);
    expect(groupSizes(samples.changeLeadTime).other).toBe(1);
    expect(samples.followUpFixRate).toHaveLength(4);
  });

  it('keeps no comparison group in the 30-day window of base', () => {
    const samples = comparisonSamples(base, 30);
    expect(groupSizes(samples.changeLeadTime).other).toBeLessThan(
      MIN_SAMPLE_SIZE,
    );
    expect(groupSizes(samples.followUpFixRate).other).toBeLessThan(
      MIN_SAMPLE_SIZE,
    );
  });

  it('keeps workflow version v1 at the minimum sample size', () => {
    const v1 = mixed.changes.filter(
      (change) =>
        change.authorType !== 'bot' && change.workflowVersion === 'v1',
    );
    expect(v1.length).toBeGreaterThanOrEqual(MIN_SAMPLE_SIZE);
  });
});

describe('golden dataset variant stale', () => {
  const stale = buildStaleDataset(LOAD_TIME);

  it('moves every timestamp of base back by 24 hours and changes nothing else', () => {
    const shifted = JSON.parse(
      JSON.stringify(base, function (key, value: unknown) {
        const original: unknown = (this as Record<string, unknown>)[key];
        return original instanceof Date ? original.getTime() - DAY_MS : value;
      }),
    ) as unknown;
    expect(withTimesAsNumbers(stale)).toEqual(shifted);
  });

  it('finishes its last successful run more than twice the default refresh interval before the load', () => {
    const lastRun = stale.collectionRuns.at(-1);
    expect(lastRun?.outcome).toBe('succeeded');
    const age = LOAD_TIME.getTime() - (lastRun?.finishedAt?.getTime() ?? 0);
    expect(age).toBe(DAY_MS);
    expect(age).toBeGreaterThan(
      2 * DEFAULT_REFRESH_INTERVAL_MINUTES * MINUTE_MS,
    );
  });
});
