import { describe, expect, it } from 'vitest';
import {
  aiWorkflowSchema,
  comparisonSectionSchema,
  dashboardContextSchema,
  dashboardResponseSchema,
  dataQualityWarningSchema,
  deliverySchema,
  traceabilitySchema,
} from './dashboard-response';

const meta = {
  productName: 'AI-native SDLC metrics',
  repository: 'regoczy/ai-native-sdlc',
  timezone: 'UTC',
  asOf: '2026-12-29T14:03:11Z',
  stale: false,
  refreshIntervalMinutes: 60,
  minSampleSize: 5,
  window: {
    days: 30,
    from: '2026-11-30T00:00:00Z',
    to: '2026-12-29T14:03:11Z',
  },
  bucket: 'day',
};

const bucket = {
  from: '2026-12-29',
  to: '2026-12-29',
  value: 3,
  sampleSize: 3,
  lowSample: true,
  partial: true,
};

const okMetric = {
  status: 'ok',
  value: 18.25,
  sampleSize: 7,
  attribution: 'deployment_time',
  trend: [bucket],
};

const noDataMetric = {
  status: 'no_data',
  value: null,
  sampleSize: 0,
  attribution: 'deployment_time',
  trend: [],
};

const delivery = {
  changeLeadTime: { ...okMetric, unit: 'hours', sampleOf: 'changes' },
  deploymentFrequency: {
    ...okMetric,
    value: 2.5,
    unit: 'per_week',
    sampleOf: 'deployments',
    trend: [{ ...bucket, lowSample: false }],
  },
  failedDeploymentRecoveryTime: {
    ...noDataMetric,
    unit: 'hours',
    sampleOf: 'incidents',
  },
  changeFailRate: {
    ...okMetric,
    value: 0.1,
    unit: 'ratio',
    sampleOf: 'deployments',
  },
  deploymentReworkRate: {
    ...okMetric,
    value: 0,
    unit: 'ratio',
    sampleOf: 'deployments',
  },
};

const mergeTimeMetric = {
  ...okMetric,
  unit: 'ratio',
  sampleOf: 'changes',
  attribution: 'merge_time',
};

const aiWorkflow = {
  aiAssistedShare: { ...mergeTimeMetric, value: 0.5, sampleSize: 8, count: 4 },
  aiReviewFindings: {
    ...mergeTimeMetric,
    value: 1.4,
    unit: 'per_change',
    bySeverity: { high: 1, medium: 4, low: 3, unspecified: 2 },
  },
  reviewFixRounds: {
    ...noDataMetric,
    unit: 'per_change',
    sampleOf: 'changes',
    attribution: 'merge_time',
    max: null,
  },
  aiReviewEscapeRate: { ...mergeTimeMetric, value: 0.2, findingCount: 3 },
  followUpFixRate: {
    ...mergeTimeMetric,
    status: 'insufficient_data',
    value: null,
    sampleSize: 4,
    attribution: 'observation_end',
    underObservation: { count: 6, alreadyFixed: 1 },
  },
};
const traceability = {
  specReferenceShare: { ...mergeTimeMetric, value: 0.75 },
  scenarioCoverage: {
    status: 'ok',
    value: 0.9,
    unit: 'ratio',
    sampleSize: 10,
    sampleOf: 'scenarios',
    attribution: 'snapshot',
    trend: null,
    snapshot: {
      commitSha: '0123456789abcdef0123456789abcdef01234567',
      generatedAt: '2026-12-29T13:40:00Z',
    },
    uncoveredScenarioIds: ['001/US2-AS4'],
  },
};

const comparisonSection = {
  changeLeadTime: {
    status: 'available',
    aiAssisted: { value: 12.5, sampleSize: 6 },
    other: { value: 20, sampleSize: 5 },
  },
  followUpFixRate: {
    status: 'no_comparison_group',
    reason: 'Fewer than 5 changes in the group of other changes.',
    sampleSizes: { aiAssisted: 7, other: 2 },
  },
  note: 'This comparison shows correlation, not cause.',
};

const context = {
  botChangesExcluded: 4,
  awaitingDeployment: [141, 142],
  changesWithoutAiReview: 3,
  changesWithIncompleteAiReviewData: 2,
  openIncidents: 1,
};

const warning = {
  code: 'deployment_record_invalid',
  count: 2,
  refs: ['deploy-57', 'deploy-58'],
};

const response = {
  meta,
  delivery,
  aiWorkflow,
  traceability,
  comparison: comparisonSection,
  context,
  dataQuality: [warning],
};

/** Every metric of a section with no data; the trend and the other fields are kept. */
const withoutData = (section: Record<string, object>) =>
  Object.fromEntries(
    Object.entries(section).map(([name, metric]) => [
      name,
      { ...metric, status: 'no_data', value: null, sampleSize: 0 },
    ]),
  );

describe('dashboardResponseSchema', () => {
  it('accepts the full response', () => {
    expect(dashboardResponseSchema.parse(response)).toEqual(response);
  });

  it('accepts a response before the first successful run', () => {
    const empty = {
      meta: { ...meta, asOf: null },
      delivery: withoutData(delivery),
      aiWorkflow: {
        ...withoutData(aiWorkflow),
        aiAssistedShare: {
          ...aiWorkflow.aiAssistedShare,
          status: 'no_data',
          value: null,
          sampleSize: 0,
          count: 0,
        },
      },
      traceability: {
        ...withoutData(traceability),
        scenarioCoverage: {
          ...traceability.scenarioCoverage,
          status: 'no_data',
          value: null,
          sampleSize: 0,
          snapshot: null,
          uncoveredScenarioIds: [],
        },
      },
      comparison: {
        ...comparisonSection,
        changeLeadTime: {
          status: 'no_comparison_group',
          reason: 'Fewer than 5 changes in both groups.',
          sampleSizes: { aiAssisted: 0, other: 0 },
        },
      },
      context: {
        botChangesExcluded: 0,
        awaitingDeployment: [],
        changesWithoutAiReview: 0,
        changesWithIncompleteAiReviewData: 0,
        openIncidents: 0,
      },
      dataQuality: [],
    };
    expect(dashboardResponseSchema.safeParse(empty).success).toBe(true);
  });

  it('accepts several warnings with different codes', () => {
    const dataQuality = [
      warning,
      { code: 'incident_unknown_deployment', count: 1, refs: ['#142'] },
      { code: 'ai_review_result_unreadable', count: 2, refs: ['#116', '#122'] },
      { code: 'traceability_report_unavailable', count: 1, refs: ['0123456'] },
      { code: 'unknown_scenario_id_in_tests', count: 1, refs: ['001/US2-AS9'] },
    ];
    expect(
      dashboardResponseSchema.safeParse({ ...response, dataQuality }).success,
    ).toBe(true);
  });

  it.each([
    ['meta is missing', { meta: undefined }],
    ['delivery is missing', { delivery: undefined }],
    ['aiWorkflow is missing', { aiWorkflow: undefined }],
    ['traceability is missing', { traceability: undefined }],
    ['comparison is missing', { comparison: undefined }],
    [
      'a section is not valid',
      { comparison: { ...comparisonSection, note: '' } },
    ],
    ['context is missing', { context: undefined }],
    ['dataQuality is missing', { dataQuality: undefined }],
    ['meta is not valid', { meta: { ...meta, timezone: 'CET' } }],
    ['two warnings have the same code', { dataQuality: [warning, warning] }],
  ])('rejects a response where %s', (_case, overrides) => {
    expect(
      dashboardResponseSchema.safeParse({ ...response, ...overrides }).success,
    ).toBe(false);
  });
});

describe('deliverySchema', () => {
  it('accepts the five delivery metrics', () => {
    expect(deliverySchema.parse(delivery)).toEqual(delivery);
  });

  it.each(Object.keys(delivery))('rejects delivery without %s', (name) => {
    expect(
      deliverySchema.safeParse({ ...delivery, [name]: undefined }).success,
    ).toBe(false);
  });

  it.each([
    ['changeLeadTime', { unit: 'ratio' }],
    ['changeLeadTime', { sampleOf: 'deployments' }],
    ['changeLeadTime', { attribution: 'merge_time' }],
    ['deploymentFrequency', { unit: 'per_change' }],
    ['deploymentFrequency', { sampleOf: 'changes' }],
    ['failedDeploymentRecoveryTime', { sampleOf: 'deployments' }],
    ['failedDeploymentRecoveryTime', { attribution: 'observation_end' }],
    ['changeFailRate', { unit: 'hours' }],
    ['deploymentReworkRate', { sampleOf: 'changes' }],
  ] as const)('rejects %s with %o', (name, overrides) => {
    const metric = { ...delivery[name], ...overrides };
    expect(
      deliverySchema.safeParse({ ...delivery, [name]: metric }).success,
    ).toBe(false);
  });

  it('keeps the rules of a metric', () => {
    const changeFailRate = { ...delivery.changeFailRate, sampleSize: 4 };
    expect(
      deliverySchema.safeParse({ ...delivery, changeFailRate }).success,
    ).toBe(false);
  });

  it('rejects a low-sample bucket in deployment frequency', () => {
    const deploymentFrequency = {
      ...delivery.deploymentFrequency,
      trend: [{ ...bucket, lowSample: true }],
    };
    expect(
      deliverySchema.safeParse({ ...delivery, deploymentFrequency }).success,
    ).toBe(false);
  });

  it.each(Object.keys(delivery))('rejects %s without a trend', (name) => {
    const metric = {
      ...delivery[name as keyof typeof delivery],
      trend: null,
    };
    expect(
      deliverySchema.safeParse({ ...delivery, [name]: metric }).success,
    ).toBe(false);
  });
});

describe('aiWorkflowSchema', () => {
  it('accepts the five AI workflow metrics', () => {
    expect(aiWorkflowSchema.parse(aiWorkflow)).toEqual(aiWorkflow);
  });

  it.each(Object.keys(aiWorkflow))('rejects aiWorkflow without %s', (name) => {
    expect(
      aiWorkflowSchema.safeParse({ ...aiWorkflow, [name]: undefined }).success,
    ).toBe(false);
  });

  it('accepts a review–fix round maximum while the mean has too small a sample', () => {
    const reviewFixRounds = {
      ...aiWorkflow.reviewFixRounds,
      status: 'insufficient_data',
      sampleSize: 3,
      max: 4,
    };
    expect(
      aiWorkflowSchema.safeParse({ ...aiWorkflow, reviewFixRounds }).success,
    ).toBe(true);
  });

  it.each([
    ['aiAssistedShare', { unit: 'per_change' }],
    ['aiAssistedShare', { attribution: 'deployment_time' }],
    ['aiAssistedShare', { count: undefined }],
    ['aiAssistedShare', { count: 9 }],
    ['aiReviewFindings', { unit: 'ratio' }],
    ['aiReviewFindings', { sampleOf: 'deployments' }],
    ['aiReviewFindings', { bySeverity: { high: 1, medium: 4, low: 3 } }],
    [
      'aiReviewFindings',
      { bySeverity: { high: -1, medium: 4, low: 3, unspecified: 2 } },
    ],
    ['reviewFixRounds', { attribution: 'observation_end' }],
    ['reviewFixRounds', { max: undefined }],
    ['reviewFixRounds', { max: 1.5 }],
    ['aiReviewEscapeRate', { unit: 'per_change' }],
    ['aiReviewEscapeRate', { findingCount: -1 }],
    ['followUpFixRate', { attribution: 'merge_time' }],
    ['followUpFixRate', { underObservation: undefined }],
    ['followUpFixRate', { underObservation: { count: 1, alreadyFixed: 2 } }],
  ] as const)('rejects %s with %o', (name, overrides) => {
    const metric = { ...aiWorkflow[name], ...overrides };
    expect(
      aiWorkflowSchema.safeParse({ ...aiWorkflow, [name]: metric }).success,
    ).toBe(false);
  });

  it('keeps the rules of a metric', () => {
    const aiReviewEscapeRate = {
      ...aiWorkflow.aiReviewEscapeRate,
      value: null,
    };
    expect(
      aiWorkflowSchema.safeParse({ ...aiWorkflow, aiReviewEscapeRate }).success,
    ).toBe(false);
  });

  it.each(Object.keys(aiWorkflow))('rejects %s without a trend', (name) => {
    const metric = {
      ...aiWorkflow[name as keyof typeof aiWorkflow],
      trend: null,
    };
    expect(
      aiWorkflowSchema.safeParse({ ...aiWorkflow, [name]: metric }).success,
    ).toBe(false);
  });
});

describe('traceabilitySchema', () => {
  it('accepts the two traceability metrics', () => {
    expect(traceabilitySchema.parse(traceability)).toEqual(traceability);
  });

  it('accepts scenario coverage before the first traceability report', () => {
    const scenarioCoverage = {
      ...traceability.scenarioCoverage,
      status: 'no_data',
      value: null,
      sampleSize: 0,
      snapshot: null,
      uncoveredScenarioIds: [],
    };
    expect(
      traceabilitySchema.safeParse({ ...traceability, scenarioCoverage })
        .success,
    ).toBe(true);
  });

  it.each(Object.keys(traceability))(
    'rejects traceability without %s',
    (name) => {
      expect(
        traceabilitySchema.safeParse({ ...traceability, [name]: undefined })
          .success,
      ).toBe(false);
    },
  );

  it.each([
    ['specReferenceShare', { attribution: 'snapshot' }],
    ['specReferenceShare', { sampleOf: 'scenarios' }],
    ['specReferenceShare', { trend: null }],
    ['scenarioCoverage', { trend: [] }],
    ['scenarioCoverage', { sampleOf: 'changes' }],
    ['scenarioCoverage', { attribution: 'merge_time' }],
    ['scenarioCoverage', { snapshot: undefined }],
    [
      'scenarioCoverage',
      {
        snapshot: {
          commitSha: '0123456',
          generatedAt: '2026-12-29T13:40:00Z',
        },
      },
    ],
    [
      'scenarioCoverage',
      {
        snapshot: {
          commitSha: '0123456789abcdef0123456789abcdef01234567',
          generatedAt: '2026-12-29',
        },
      },
    ],
    ['scenarioCoverage', { uncoveredScenarioIds: ['US2-AS4'] }],
    ['scenarioCoverage', { uncoveredScenarioIds: undefined }],
  ] as const)('rejects %s with %o', (name, overrides) => {
    const metric = { ...traceability[name], ...overrides };
    expect(
      traceabilitySchema.safeParse({ ...traceability, [name]: metric }).success,
    ).toBe(false);
  });
});

describe('comparisonSectionSchema', () => {
  it('accepts one metric compared and the other without a comparison group', () => {
    expect(comparisonSectionSchema.parse(comparisonSection)).toEqual(
      comparisonSection,
    );
  });

  it.each([
    ['changeLeadTime is missing', { changeLeadTime: undefined }],
    ['followUpFixRate is missing', { followUpFixRate: undefined }],
    ['the note is missing', { note: undefined }],
    ['the note is empty', { note: '' }],
    [
      'a comparison is not valid',
      {
        changeLeadTime: {
          ...comparisonSection.changeLeadTime,
          other: { value: 20, sampleSize: 4 },
        },
      },
    ],
  ])('rejects a comparison section where %s', (_case, overrides) => {
    expect(
      comparisonSectionSchema.safeParse({ ...comparisonSection, ...overrides })
        .success,
    ).toBe(false);
  });
});

describe('dashboardContextSchema', () => {
  it('accepts the context values', () => {
    expect(dashboardContextSchema.parse(context)).toEqual(context);
  });

  it.each([
    ['botChangesExcluded is negative', { botChangesExcluded: -1 }],
    ['openIncidents is not an integer', { openIncidents: 0.5 }],
    ['openIncidents is missing', { openIncidents: undefined }],
    [
      'changesWithoutAiReview is missing',
      { changesWithoutAiReview: undefined },
    ],
    ['changesWithoutAiReview is negative', { changesWithoutAiReview: -1 }],
    [
      'changesWithIncompleteAiReviewData is missing',
      { changesWithIncompleteAiReviewData: undefined },
    ],
    [
      'changesWithIncompleteAiReviewData is not an integer',
      { changesWithIncompleteAiReviewData: 1.5 },
    ],
    ['a pull request number is 0', { awaitingDeployment: [0] }],
    ['a pull request number is text', { awaitingDeployment: ['#141'] }],
    ['a pull request is listed twice', { awaitingDeployment: [141, 141] }],
  ])('rejects context where %s', (_case, overrides) => {
    expect(
      dashboardContextSchema.safeParse({ ...context, ...overrides }).success,
    ).toBe(false);
  });
});

describe('dataQualityWarningSchema', () => {
  it('accepts a warning', () => {
    expect(dataQualityWarningSchema.parse(warning)).toEqual(warning);
  });

  it('accepts 20 references for a larger count', () => {
    const refs = Array.from({ length: 20 }, (_, index) => `#${index + 1}`);
    expect(
      dataQualityWarningSchema.safeParse({ ...warning, count: 35, refs })
        .success,
    ).toBe(true);
  });

  it.each([
    ['the code is unknown', { code: 'deployment_late' }],
    ['the count is 0', { count: 0, refs: [] }],
    ['refs name more items than count', { count: 1 }],
    [
      'refs name more than 20 items',
      {
        count: 21,
        refs: Array.from({ length: 21 }, (_, index) => `#${index + 1}`),
      },
    ],
    ['a reference is empty', { refs: ['deploy-57', ''] }],
  ])('rejects a warning where %s', (_case, overrides) => {
    expect(
      dataQualityWarningSchema.safeParse({ ...warning, ...overrides }).success,
    ).toBe(false);
  });
});
