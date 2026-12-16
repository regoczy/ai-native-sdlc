import { describe, expect, it } from 'vitest';
import {
  dashboardContextSchema,
  dashboardResponseSchema,
  dataQualityWarningSchema,
  deliverySchema,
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

const context = {
  botChangesExcluded: 4,
  awaitingDeployment: [141, 142],
  openIncidents: 1,
};

const warning = {
  code: 'deployment_record_invalid',
  count: 2,
  refs: ['deploy-57', 'deploy-58'],
};

const response = { meta, delivery, context, dataQuality: [warning] };

describe('dashboardResponseSchema', () => {
  it('accepts the first part of the response', () => {
    expect(dashboardResponseSchema.parse(response)).toEqual(response);
  });

  it('accepts a response before the first successful run', () => {
    const empty = {
      meta: { ...meta, asOf: null },
      delivery: Object.fromEntries(
        Object.entries(delivery).map(([name, metric]) => [
          name,
          { ...metric, ...noDataMetric },
        ]),
      ),
      context: {
        botChangesExcluded: 0,
        awaitingDeployment: [],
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
    ];
    expect(
      dashboardResponseSchema.safeParse({ ...response, dataQuality }).success,
    ).toBe(true);
  });

  it.each([
    ['meta is missing', { meta: undefined }],
    ['delivery is missing', { delivery: undefined }],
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
});

describe('dashboardContextSchema', () => {
  it('accepts the delivery context values', () => {
    expect(dashboardContextSchema.parse(context)).toEqual(context);
  });

  it.each([
    ['botChangesExcluded is negative', { botChangesExcluded: -1 }],
    ['openIncidents is not an integer', { openIncidents: 0.5 }],
    ['openIncidents is missing', { openIncidents: undefined }],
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
