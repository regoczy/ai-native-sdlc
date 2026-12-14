import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  comparisonSchema,
  dashboardMetaSchema,
  dataQualityCodeSchema,
  errorResponseSchema,
  metricSchema,
  statusForSampleSize,
  trendBucketSchema,
  windowQuerySchema,
} from './metric';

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
  from: '2026-12-28',
  to: '2026-12-28',
  value: 12.5,
  sampleSize: 6,
  lowSample: false,
  partial: false,
};

const metric = {
  status: 'ok',
  value: 18.25,
  unit: 'hours',
  sampleSize: 7,
  sampleOf: 'changes',
  attribution: 'deployment_time',
  trend: [
    bucket,
    {
      ...bucket,
      from: '2026-12-29',
      to: '2026-12-29',
      value: 30,
      sampleSize: 1,
      lowSample: true,
      partial: true,
    },
  ],
};

const available = {
  status: 'available',
  aiAssisted: { value: 20.5, sampleSize: 12 },
  other: { value: 31, sampleSize: 5 },
};

const noComparisonGroup = {
  status: 'no_comparison_group',
  reason: 'Fewer than 5 changes that are not AI-assisted.',
  sampleSizes: { aiAssisted: 12, other: 2 },
};

describe('windowQuerySchema', () => {
  it.each([
    ['7', 7],
    ['30', 30],
    ['90', 90],
  ])('parses window=%s as %d days', (text, days) => {
    expect(windowQuerySchema.parse({ window: text })).toEqual({ window: days });
  });

  it('defaults to 30 days when window is missing', () => {
    expect(windowQuerySchema.parse({})).toEqual({ window: 30 });
  });

  it('strips other query parameters', () => {
    expect(windowQuerySchema.parse({ window: '7', page: '2' })).toEqual({
      window: 7,
    });
  });

  it.each([
    ['another number of days', '14'],
    ['an empty value', ''],
    ['a number instead of text', 30],
    ['a repeated parameter', ['7', '30']],
    ['a value with spaces', ' 30'],
  ])('rejects %s', (_case, window) => {
    expect(windowQuerySchema.safeParse({ window }).success).toBe(false);
  });
});

describe('errorResponseSchema', () => {
  it('accepts the error shape', () => {
    const body = { error: { code: 'bad_request', message: 'Invalid window' } };
    expect(errorResponseSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['the error object is missing', { code: 'bad_request', message: 'x' }],
    ['the code is missing', { error: { message: 'x' } }],
    ['the code is empty', { error: { code: '', message: 'x' } }],
    ['the message is missing', { error: { code: 'bad_request' } }],
    ['the message is not a string', { error: { code: 'x', message: 1 } }],
  ])('rejects a body where %s', (_case, body) => {
    expect(errorResponseSchema.safeParse(body).success).toBe(false);
  });
});

describe('dashboardMetaSchema', () => {
  it('accepts a meta object for the 30-day window', () => {
    expect(dashboardMetaSchema.parse(meta)).toEqual(meta);
  });

  it('accepts weekly buckets for the 90-day window', () => {
    const ninety = {
      ...meta,
      window: { ...meta.window, days: 90, from: '2026-10-01T00:00:00Z' },
      bucket: 'week',
    };
    expect(dashboardMetaSchema.safeParse(ninety).success).toBe(true);
  });

  it('accepts a null asOf before the first successful run', () => {
    expect(dashboardMetaSchema.safeParse({ ...meta, asOf: null }).success).toBe(
      true,
    );
  });

  it.each([
    ['repository is not owner/name', { repository: 'ai-native-sdlc' }],
    ['timezone is not UTC', { timezone: 'Europe/Budapest' }],
    ['asOf has an offset', { asOf: '2026-12-29T15:03:11+01:00' }],
    ['refreshIntervalMinutes is 0', { refreshIntervalMinutes: 0 }],
    ['minSampleSize is not 5', { minSampleSize: 3 }],
    ['window days is 14', { window: { ...meta.window, days: 14 } }],
    [
      'window from is after to',
      { window: { ...meta.window, from: '2026-12-30T00:00:00Z' } },
    ],
    ['bucket is week for the 30-day window', { bucket: 'week' }],
    [
      'bucket is day for the 90-day window',
      { window: { ...meta.window, days: 90 }, bucket: 'day' },
    ],
    ['bucket is month', { bucket: 'month' }],
    ['productName is empty', { productName: '' }],
  ])('rejects a meta object where %s', (_case, overrides) => {
    expect(
      dashboardMetaSchema.safeParse({ ...meta, ...overrides }).success,
    ).toBe(false);
  });
});

describe('statusForSampleSize', () => {
  it.each([
    [0, 'no_data'],
    [1, 'insufficient_data'],
    [4, 'insufficient_data'],
    [5, 'ok'],
    [120, 'ok'],
  ])('gives sample size %d the status %s', (sampleSize, status) => {
    expect(statusForSampleSize(sampleSize)).toBe(status);
  });
});

describe('trendBucketSchema', () => {
  it('accepts a bucket', () => {
    expect(trendBucketSchema.parse(bucket)).toEqual(bucket);
  });

  it('accepts an empty bucket with a null value', () => {
    expect(
      trendBucketSchema.safeParse({ ...bucket, value: null, sampleSize: 0 })
        .success,
    ).toBe(true);
  });

  it('accepts a weekly bucket', () => {
    expect(
      trendBucketSchema.safeParse({
        ...bucket,
        from: '2026-12-23',
        to: '2026-12-29',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['from is a timestamp', { from: '2026-12-28T00:00:00Z' }],
    ['from is after to', { from: '2026-12-29' }],
    ['sampleSize is negative', { sampleSize: -1 }],
    ['sampleSize is not an integer', { sampleSize: 1.5 }],
    ['lowSample is missing', { lowSample: undefined }],
    ['partial is not a boolean', { partial: 'no' }],
  ])('rejects a bucket where %s', (_case, overrides) => {
    expect(
      trendBucketSchema.safeParse({ ...bucket, ...overrides }).success,
    ).toBe(false);
  });
});

describe('metricSchema', () => {
  it('accepts a metric with a value and a trend', () => {
    expect(metricSchema.parse(metric)).toEqual(metric);
  });

  it('accepts an insufficient-data metric without a value', () => {
    expect(
      metricSchema.safeParse({
        ...metric,
        status: 'insufficient_data',
        value: null,
        sampleSize: 4,
      }).success,
    ).toBe(true);
  });

  it('accepts a no-data metric without a value', () => {
    expect(
      metricSchema.safeParse({
        ...metric,
        status: 'no_data',
        value: null,
        sampleSize: 0,
        trend: [],
      }).success,
    ).toBe(true);
  });

  it('accepts a snapshot metric without a trend', () => {
    expect(
      metricSchema.safeParse({
        ...metric,
        unit: 'ratio',
        value: 0.8,
        sampleOf: 'scenarios',
        attribution: 'snapshot',
        trend: null,
      }).success,
    ).toBe(true);
  });

  it('keeps its rules when the response extends it', () => {
    const withCount = metricSchema.safeExtend({ count: z.number().int() });
    expect(withCount.safeParse({ ...metric, count: 3 }).success).toBe(true);
    expect(
      withCount.safeParse({ ...metric, count: 3, value: null }).success,
    ).toBe(false);
  });

  it.each([
    ['status is ok with a sample of 4', { sampleSize: 4 }],
    ['status is ok with a sample of 0', { sampleSize: 0 }],
    [
      'status is insufficient_data with a sample of 5',
      { status: 'insufficient_data', value: null, sampleSize: 5 },
    ],
    [
      'status is no_data with a sample of 1',
      { status: 'no_data', value: null, sampleSize: 1 },
    ],
    ['status is ok without a value', { value: null }],
    [
      'status is insufficient_data with a value',
      { status: 'insufficient_data', sampleSize: 3 },
    ],
    ['status is unknown', { status: 'stale' }],
    ['unit is unknown', { unit: 'days' }],
    ['sampleOf is unknown', { sampleOf: 'people' }],
    ['attribution is unknown', { attribution: 'open_time' }],
    ['trend is missing', { trend: undefined }],
    ['trend is newest first', { trend: [...metric.trend].reverse() }],
    ['trend buckets overlap', { trend: [bucket, bucket] }],
  ])('rejects a metric where %s', (_case, overrides) => {
    expect(metricSchema.safeParse({ ...metric, ...overrides }).success).toBe(
      false,
    );
  });
});

describe('comparisonSchema', () => {
  it('accepts an available comparison', () => {
    expect(comparisonSchema.parse(available)).toEqual(available);
  });

  it('accepts a comparison without a comparison group', () => {
    expect(comparisonSchema.parse(noComparisonGroup)).toEqual(
      noComparisonGroup,
    );
  });

  it.each([
    [
      'an available group has a sample below 5',
      { ...available, other: { value: 31, sampleSize: 4 } },
    ],
    [
      'an available comparison has no other group',
      { status: 'available', aiAssisted: available.aiAssisted },
    ],
    [
      'an available group has no value',
      { ...available, aiAssisted: { value: null, sampleSize: 12 } },
    ],
    [
      'no comparison group is claimed while both samples reach 5',
      { ...noComparisonGroup, sampleSizes: { aiAssisted: 12, other: 5 } },
    ],
    ['no reason is given', { ...noComparisonGroup, reason: '' }],
    [
      'a sample size is negative',
      { ...noComparisonGroup, sampleSizes: { aiAssisted: -1, other: 2 } },
    ],
    ['status is unknown', { ...available, status: 'partial' }],
  ])('rejects a comparison where %s', (_case, input) => {
    expect(comparisonSchema.safeParse(input).success).toBe(false);
  });
});

describe('dataQualityCodeSchema', () => {
  it('accepts every code of the contract', () => {
    for (const code of dataQualityCodeSchema.options) {
      expect(dataQualityCodeSchema.parse(code)).toBe(code);
    }
    expect(dataQualityCodeSchema.options).toHaveLength(8);
  });

  it('rejects an unknown code', () => {
    expect(dataQualityCodeSchema.safeParse('incident_unresolved').success).toBe(
      false,
    );
  });
});
