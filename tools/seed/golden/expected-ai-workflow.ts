import type { WindowDays } from '@ai-native-sdlc/contracts';
import { mergeCommitSha } from './base';
import { day, week, type ExpectedMetric } from './expected-delivery';

/** The hand-calculated AI-assisted share, with the count of AI-assisted changes. */
export interface ExpectedAiAssistedShare extends ExpectedMetric {
  readonly count: number;
}

/** The hand-calculated AI review findings per change, with the counts by severity. */
export interface ExpectedAiReviewFindings extends ExpectedMetric {
  readonly bySeverity: {
    readonly high: number;
    readonly medium: number;
    readonly low: number;
    readonly unspecified: number;
  };
}

/** The hand-calculated review–fix rounds, with the maximum. */
export interface ExpectedReviewFixRounds extends ExpectedMetric {
  readonly max: number | null;
}

/** The hand-calculated AI review escape rate, with the number of escaped findings. */
export interface ExpectedAiReviewEscapeRate extends ExpectedMetric {
  readonly findingCount: number;
}

/**
 * The hand-calculated follow-up fix rate, with the changes under observation.
 *
 * @remarks
 * `underObservation` counts the changes under observation at `asOf`, so it is
 * the same in every window.
 */
export interface ExpectedFollowUpFixRate extends ExpectedMetric {
  readonly underObservation: {
    readonly count: number;
    readonly alreadyFixed: number;
  };
}

/** The hand-calculated values of the AI workflow metrics in one window. */
export interface ExpectedAiWorkflow {
  readonly aiAssistedShare: ExpectedAiAssistedShare;
  readonly aiReviewFindings: ExpectedAiReviewFindings;
  readonly reviewFixRounds: ExpectedReviewFixRounds;
  readonly aiReviewEscapeRate: ExpectedAiReviewEscapeRate;
  readonly followUpFixRate: ExpectedFollowUpFixRate;
}

/**
 * The AI workflow values of the golden dataset `base`, calculated by hand,
 * per window (SC-002).
 *
 * @remarks
 * `README.md`, "Expected AI workflow, traceability, and comparison values",
 * shows the working. The values were not produced by running
 * `libs/metrics`; `expected-ai-workflow.spec.ts` checks that the library gives
 * the same. A ratio or a mean is written as the fraction it was counted
 * as. The variant `stale` has the same values; `mixed` has other values for
 * the AI-assisted share, and only its comparison is recorded, in
 * {@link EXPECTED_MIXED_COMPARISON}.
 */
export const EXPECTED_AI_WORKFLOW: Readonly<
  Record<WindowDays, ExpectedAiWorkflow>
> = {
  7: {
    aiAssistedShare: {
      status: 'ok',
      value: 8 / 8,
      sampleSize: 8,
      count: 8,
      trend: [
        day(-6, 1, 1),
        day(-5, 1, 1),
        day(-4, 1, 1),
        day(-3, 1, 1),
        day(-2, 2 / 2, 2),
        day(-1, 2 / 2, 2),
      ],
    },
    aiReviewFindings: {
      status: 'ok',
      value: 6 / 8,
      sampleSize: 8,
      bySeverity: { high: 1, medium: 2, low: 2, unspecified: 1 },
      trend: [
        day(-6, 1, 1),
        day(-5, 0, 1),
        day(-4, 2, 1),
        day(-3, 0, 1),
        day(-2, 1 / 2, 2),
        day(-1, 2 / 2, 2),
      ],
    },
    reviewFixRounds: {
      status: 'ok',
      value: 10 / 8,
      sampleSize: 8,
      max: 2,
      trend: [
        day(-6, 2, 1),
        day(-5, 1, 1),
        day(-4, 1, 1),
        day(-3, 1, 1),
        day(-2, 2 / 2, 2),
        day(-1, 3 / 2, 2),
      ],
    },
    aiReviewEscapeRate: {
      status: 'ok',
      value: 0 / 8,
      sampleSize: 8,
      findingCount: 0,
      trend: [
        day(-6, 0, 1),
        day(-5, 0, 1),
        day(-4, 0, 1),
        day(-3, 0, 1),
        day(-2, 0, 2),
        day(-1, 0, 2),
      ],
    },
    followUpFixRate: {
      status: 'insufficient_data',
      value: null,
      sampleSize: 4,
      underObservation: { count: 11, alreadyFixed: 1 },
      trend: [day(-6, 1, 1), day(-5, 1, 1), day(-4, 0, 1), day(-2, 0, 1)],
    },
  },
  30: {
    aiAssistedShare: {
      status: 'ok',
      value: 19 / 20,
      sampleSize: 20,
      count: 19,
      trend: [
        day(-29, 1, 1),
        day(-28, 1, 1),
        day(-27, 1, 1),
        day(-25, 1, 1),
        day(-22, 1, 1),
        day(-20, 1, 1),
        day(-19, 1, 1),
        day(-18, 1, 1),
        day(-16, 1, 1),
        day(-13, 1, 1),
        day(-11, 0, 1),
        day(-8, 1, 1),
        day(-6, 1, 1),
        day(-5, 1, 1),
        day(-4, 1, 1),
        day(-3, 1, 1),
        day(-2, 2 / 2, 2),
        day(-1, 2 / 2, 2),
      ],
    },
    aiReviewFindings: {
      status: 'ok',
      value: 18 / 17,
      sampleSize: 17,
      bySeverity: { high: 4, medium: 5, low: 7, unspecified: 2 },
      trend: [
        day(-29, 2, 1),
        day(-28, 1, 1),
        day(-27, 1, 1),
        day(-22, 3, 1),
        day(-20, 0, 1),
        day(-19, 1, 1),
        day(-18, 1, 1),
        day(-13, 2, 1),
        day(-8, 1, 1),
        day(-6, 1, 1),
        day(-5, 0, 1),
        day(-4, 2, 1),
        day(-3, 0, 1),
        day(-2, 1 / 2, 2),
        day(-1, 2 / 2, 2),
      ],
    },
    reviewFixRounds: {
      status: 'ok',
      value: 26 / 19,
      sampleSize: 19,
      max: 3,
      trend: [
        day(-29, 2, 1),
        day(-28, 1, 1),
        day(-27, 1, 1),
        day(-25, 2, 1),
        day(-22, 3, 1),
        day(-20, 1, 1),
        day(-19, 1, 1),
        day(-18, 1, 1),
        day(-16, 1, 1),
        day(-13, 2, 1),
        day(-8, 1, 1),
        day(-6, 2, 1),
        day(-5, 1, 1),
        day(-4, 1, 1),
        day(-3, 1, 1),
        day(-2, 2 / 2, 2),
        day(-1, 3 / 2, 2),
      ],
    },
    aiReviewEscapeRate: {
      status: 'ok',
      value: 1 / 19,
      sampleSize: 19,
      findingCount: 1,
      trend: [
        day(-29, 0, 1),
        day(-28, 0, 1),
        day(-27, 0, 1),
        day(-25, 0, 1),
        day(-22, 1, 1),
        day(-20, 0, 1),
        day(-19, 0, 1),
        day(-18, 0, 1),
        day(-16, 0, 1),
        day(-13, 0, 1),
        day(-8, 0, 1),
        day(-6, 0, 1),
        day(-5, 0, 1),
        day(-4, 0, 1),
        day(-3, 0, 1),
        day(-2, 0, 2),
        day(-1, 0, 2),
      ],
    },
    followUpFixRate: {
      status: 'ok',
      value: 4 / 13,
      sampleSize: 13,
      underObservation: { count: 11, alreadyFixed: 1 },
      trend: [
        day(-28, 1, 1),
        day(-25, 0, 1),
        day(-21, 0, 1),
        day(-20, 0, 1),
        day(-15, 1, 1),
        day(-14, 0, 1),
        day(-13, 0, 1),
        day(-11, 0, 1),
        day(-8, 0, 1),
        day(-6, 1, 1),
        day(-5, 1, 1),
        day(-4, 0, 1),
        day(-2, 0, 1),
      ],
    },
  },
  90: {
    aiAssistedShare: {
      status: 'ok',
      value: 27 / 30,
      sampleSize: 30,
      count: 27,
      trend: [
        week(-84, 1 / 2, 2),
        week(-77, 1, 1),
        week(-63, 1, 1),
        week(-56, 1, 1),
        week(-49, 1, 1),
        week(-42, 1, 1),
        week(-35, 1 / 2, 2),
        week(-28, 3 / 3, 3),
        week(-21, 3 / 3, 3),
        week(-14, 4 / 4, 4),
        week(-7, 2 / 3, 3),
        week(0, 8 / 8, 8),
      ],
    },
    aiReviewFindings: {
      status: 'ok',
      value: 26 / 25,
      sampleSize: 25,
      bySeverity: { high: 5, medium: 7, low: 11, unspecified: 3 },
      trend: [
        week(-84, 1, 1),
        week(-77, 2, 1),
        week(-63, 1, 1),
        week(-56, 0, 1),
        week(-49, 1, 1),
        week(-42, 2, 1),
        week(-35, 1, 1),
        week(-28, 3 / 3, 3),
        week(-21, 4 / 2, 2),
        week(-14, 2 / 3, 3),
        week(-7, 3 / 2, 2),
        week(0, 6 / 8, 8),
      ],
    },
    reviewFixRounds: {
      status: 'ok',
      value: 36 / 27,
      sampleSize: 27,
      max: 3,
      trend: [
        week(-84, 1, 1),
        week(-77, 2, 1),
        week(-63, 1, 1),
        week(-56, 1, 1),
        week(-49, 1, 1),
        week(-42, 2, 1),
        week(-35, 1, 1),
        week(-28, 4 / 3, 3),
        week(-21, 6 / 3, 3),
        week(-14, 4 / 4, 4),
        week(-7, 3 / 2, 2),
        week(0, 10 / 8, 8),
      ],
    },
    aiReviewEscapeRate: {
      status: 'ok',
      value: 1 / 27,
      sampleSize: 27,
      findingCount: 1,
      trend: [
        week(-84, 0, 1),
        week(-77, 0, 1),
        week(-63, 0, 1),
        week(-56, 0, 1),
        week(-49, 0, 1),
        week(-42, 0, 1),
        week(-35, 0, 1),
        week(-28, 0, 3),
        week(-21, 1 / 3, 3),
        week(-14, 0, 4),
        week(-7, 0, 2),
        week(0, 0, 8),
      ],
    },
    followUpFixRate: {
      status: 'ok',
      value: 5 / 20,
      sampleSize: 20,
      underObservation: { count: 11, alreadyFixed: 1 },
      trend: [
        week(-77, 0, 1),
        week(-70, 0, 2),
        week(-63, 0, 1),
        week(-49, 1, 1),
        week(-42, 0, 1),
        week(-35, 0, 1),
        week(-28, 1, 1),
        week(-21, 0, 2),
        week(-14, 1 / 3, 3),
        week(-7, 0, 3),
        week(0, 2 / 4, 4),
      ],
    },
  },
};

/**
 * The spec reference share of the golden dataset `base`, calculated by hand,
 * per window (SC-002).
 *
 * @remarks
 * `README.md` shows the working. The variants `mixed` and `stale` have the
 * same values: `mixed` changes no spec reference and no bot.
 */
export const EXPECTED_SPEC_REFERENCE_SHARE: Readonly<
  Record<WindowDays, ExpectedMetric>
> = {
  7: {
    status: 'ok',
    value: 7 / 8,
    sampleSize: 8,
    trend: [
      day(-6, 1, 1),
      day(-5, 1, 1),
      day(-4, 1, 1),
      day(-3, 1, 1),
      day(-2, 1 / 2, 2),
      day(-1, 2 / 2, 2),
    ],
  },
  30: {
    status: 'ok',
    value: 17 / 20,
    sampleSize: 20,
    trend: [
      day(-29, 1, 1),
      day(-28, 1, 1),
      day(-27, 1, 1),
      day(-25, 1, 1),
      day(-22, 1, 1),
      day(-20, 1, 1),
      day(-19, 1, 1),
      day(-18, 0, 1),
      day(-16, 1, 1),
      day(-13, 1, 1),
      day(-11, 0, 1),
      day(-8, 1, 1),
      day(-6, 1, 1),
      day(-5, 1, 1),
      day(-4, 1, 1),
      day(-3, 1, 1),
      day(-2, 1 / 2, 2),
      day(-1, 2 / 2, 2),
    ],
  },
  90: {
    status: 'ok',
    value: 25 / 30,
    sampleSize: 30,
    trend: [
      week(-84, 1 / 2, 2),
      week(-77, 1, 1),
      week(-63, 1, 1),
      week(-56, 1, 1),
      week(-49, 1, 1),
      week(-42, 1, 1),
      week(-35, 1 / 2, 2),
      week(-28, 3 / 3, 3),
      week(-21, 3 / 3, 3),
      week(-14, 3 / 4, 4),
      week(-7, 2 / 3, 3),
      week(0, 7 / 8, 8),
    ],
  },
};

/**
 * The scenario coverage of the golden dataset `base`, calculated by hand
 * (SC-002).
 *
 * @remarks
 * Scenario coverage is a snapshot of main: it has no window and no trend, so
 * it is the same in every window and in every variant. The snapshot time is
 * given as a day offset and a UTC time, as in `base.ts`.
 */
export const EXPECTED_SCENARIO_COVERAGE = {
  status: 'ok',
  value: 13 / 18,
  sampleSize: 18,
  snapshot: {
    commitSha: mergeCommitSha(130),
    generatedDay: -2,
    generatedTime: '09:00',
  },
  uncoveredScenarioIds: [
    '001/US2-AS6',
    '001/US3-AS2',
    '001/US4-AS1',
    '001/US4-AS2',
    '001/US4-AS3',
  ],
} as const;

/** The hand-calculated comparison of AI-assisted and other changes under one metric. */
export type ExpectedComparison =
  | {
      readonly status: 'available';
      readonly aiAssisted: {
        readonly value: number;
        readonly sampleSize: number;
      };
      readonly other: { readonly value: number; readonly sampleSize: number };
    }
  | {
      readonly status: 'no_comparison_group';
      readonly sampleSizes: {
        readonly aiAssisted: number;
        readonly other: number;
      };
    };

/** The hand-calculated comparison of both comparison metrics in one window. */
export interface ExpectedComparisonSection {
  readonly changeLeadTime: ExpectedComparison;
  readonly followUpFixRate: ExpectedComparison;
}

/**
 * The comparison of AI-assisted and other changes of the variant `mixed`,
 * calculated by hand, per window (SC-002).
 *
 * @remarks
 * `README.md` shows the working. A change lead time is the median in hours of
 * the lead times of "Change lead times"; a follow-up fix rate is written as
 * the fraction it was counted as.
 */
export const EXPECTED_MIXED_COMPARISON: Readonly<
  Record<WindowDays, ExpectedComparisonSection>
> = {
  7: {
    changeLeadTime: {
      status: 'no_comparison_group',
      sampleSizes: { aiAssisted: 7, other: 1 },
    },
    followUpFixRate: {
      status: 'no_comparison_group',
      sampleSizes: { aiAssisted: 2, other: 2 },
    },
  },
  30: {
    changeLeadTime: {
      status: 'available',
      aiAssisted: { value: 44, sampleSize: 13 },
      other: { value: 25, sampleSize: 5 },
    },
    followUpFixRate: {
      status: 'available',
      aiAssisted: { value: 3 / 8, sampleSize: 8 },
      other: { value: 1 / 5, sampleSize: 5 },
    },
  },
  90: {
    changeLeadTime: {
      status: 'available',
      aiAssisted: { value: 49, sampleSize: 21 },
      other: { value: 25, sampleSize: 7 },
    },
    followUpFixRate: {
      status: 'available',
      aiAssisted: { value: 4 / 14, sampleSize: 14 },
      other: { value: 1 / 6, sampleSize: 6 },
    },
  },
};
