import { describe, expectTypeOf, it } from 'vitest';
import type { MetricAttribution, MetricDefinition } from './definition';

// These tests are type-level: `expectTypeOf` and `@ts-expect-error` are
// checked by the typecheck target, which includes the spec files.

const definition = {
  name: 'Change lead time',
  calculation:
    'Median of the time from the earliest commit to the first deployment.',
  countedEvents: 'Non-bot changes whose first deployment is in the window.',
  attribution: {
    basis: 'deployment_time',
    rule: "Time of the change's first production deployment",
  },
  limitations: ['The author date can be set by the commit author.'],
  minSampleSize: 5,
  origin: 'dora',
} satisfies MetricDefinition;

describe('MetricDefinition', () => {
  it('uses the attribution names of the dashboard response', () => {
    expectTypeOf<MetricAttribution>().toEqualTypeOf<
      'deployment_time' | 'merge_time' | 'observation_end' | 'snapshot'
    >();
    expectTypeOf(definition).toExtend<MetricDefinition>();
  });

  it('fixes the minimum sample size to the one of the contracts', () => {
    expectTypeOf<MetricDefinition['minSampleSize']>().toEqualTypeOf<5>();
    // @ts-expect-error the minimum sample size is 5 for every metric
    const other: MetricDefinition = { ...definition, minSampleSize: 3 };
    expectTypeOf(other).not.toBeNever();
  });

  it('labels a metric as DORA or project-specific', () => {
    expectTypeOf<MetricDefinition['origin']>().toEqualTypeOf<
      'dora' | 'project_specific'
    >();
  });
});
