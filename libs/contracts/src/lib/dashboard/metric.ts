import { z } from 'zod';

/**
 * The minimum sample size below which a metric is flagged as insufficient
 * data (FR-005).
 */
export const MIN_SAMPLE_SIZE = 5;

/** The window of the dashboard when the request names none (FR-002). */
export const DEFAULT_WINDOW_DAYS = 30;

/** The length of a time window in days (FR-002). */
export const windowDaysSchema = z.union([
  z.literal(7),
  z.literal(30),
  z.literal(90),
]);

/** The length of a time window in days: 7, 30, or 90. */
export type WindowDays = z.infer<typeof windowDaysSchema>;

/** Window lengths by their text in the query string. */
const windowDaysByText = { '7': 7, '30': 30, '90': 90 } as const;

/**
 * The query parameters of the public dashboard endpoints.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Common rules".
 * `window` is the text `7`, `30`, or `90`; a missing `window` means 30. Any
 * other value, an empty one, or a repeated parameter fails, which the API
 * answers with `400`. Other parameters are stripped.
 */
export const windowQuerySchema = z.object({
  window: z
    .enum(['7', '30', '90'])
    .optional()
    .transform((text): WindowDays =>
      text === undefined ? DEFAULT_WINDOW_DAYS : windowDaysByText[text],
    ),
});

/** The parsed query parameters of the public dashboard endpoints. */
export type WindowQuery = z.infer<typeof windowQuerySchema>;

/**
 * The error body of every API response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Common rules".
 * The message never holds credentials, stack traces, or upstream response
 * bodies (FR-023); that rule belongs to the producer, not to this schema.
 */
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string(),
  }),
});

/** The error body of every API response. */
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/** A UTC timestamp in ISO 8601 form, for example `2026-12-29T14:03:11Z`. */
const timestampSchema = z.iso.datetime();

/** A calendar date in ISO 8601 form, for example `2026-12-29`. */
const dateSchema = z.iso.date();

/**
 * The `meta` object of the dashboard and workflow version responses.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md,
 * "`GET /api/v1/dashboard`". `asOf` is the completion time of the last
 * successful collection run, `null` before the first one. The 90-day window
 * has weekly buckets and the 7- and 30-day windows daily ones. Whether `stale`
 * and the window bounds agree with `asOf` belongs to the producer.
 */
export const dashboardMetaSchema = z
  .object({
    productName: z.string().min(1),
    repository: z
      .string()
      .regex(
        /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,
        'repository must be owner/name',
      ),
    timezone: z.literal('UTC'),
    asOf: timestampSchema.nullable(),
    stale: z.boolean(),
    refreshIntervalMinutes: z.number().int().min(1),
    minSampleSize: z.literal(MIN_SAMPLE_SIZE),
    window: z
      .object({
        days: windowDaysSchema,
        from: timestampSchema,
        to: timestampSchema,
      })
      .refine((window) => Date.parse(window.from) < Date.parse(window.to), {
        message: 'window.from must be before window.to',
        path: ['from'],
      }),
    bucket: z.enum(['day', 'week']),
  })
  .refine(
    (meta) => meta.bucket === (meta.window.days === 90 ? 'week' : 'day'),
    {
      message: 'bucket must be week for the 90-day window and day otherwise',
      path: ['bucket'],
    },
  );

/** The `meta` object of the dashboard and workflow version responses. */
export type DashboardMeta = z.infer<typeof dashboardMetaSchema>;

/** Whether a metric has a value, too small a sample, or no data (FR-005). */
export const metricStatusSchema = z.enum([
  'ok',
  'insufficient_data',
  'no_data',
]);

/** The status of a metric. */
export type MetricStatus = z.infer<typeof metricStatusSchema>;

/** A count of items: an integer of 0 or more. */
const countSchema = z.number().int().min(0);

/**
 * One bucket of a metric trend.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Trend".
 * `from` and `to` are the first and last day of the bucket. `value` is `null`
 * when the bucket has no items. `lowSample` marks a sample below the minimum
 * sample size, except for deployment frequency, where it is always `false`;
 * `partial` marks a bucket that is shorter than the others or still in
 * progress. Both flags are set by the producer.
 */
export const trendBucketSchema = z
  .object({
    from: dateSchema,
    to: dateSchema,
    value: z.number().nullable(),
    sampleSize: countSchema,
    lowSample: z.boolean(),
    partial: z.boolean(),
  })
  .refine((bucket) => bucket.from <= bucket.to, {
    message: 'from must not be after to',
    path: ['from'],
  });

/** One bucket of a metric trend. */
export type TrendBucket = z.infer<typeof trendBucketSchema>;

/**
 * The status that a sample size gives (FR-005).
 *
 * @param sampleSize - The number of items in the sample.
 * @returns `no_data` for 0, `insufficient_data` below {@link MIN_SAMPLE_SIZE},
 * and `ok` otherwise.
 */
export function statusForSampleSize(sampleSize: number): MetricStatus {
  if (sampleSize === 0) {
    return 'no_data';
  }
  return sampleSize < MIN_SAMPLE_SIZE ? 'insufficient_data' : 'ok';
}

/**
 * One metric of the dashboard response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Rules". The
 * status follows from `sampleSize` (see {@link statusForSampleSize}), and
 * `value` is a number exactly when the status is `ok`. `trend` is oldest first,
 * and `null` only for scenario coverage. The response adds fields to some
 * metrics; build them with `metricSchema.safeExtend(...)`, which keeps these
 * rules.
 */
export const metricSchema = z
  .object({
    status: metricStatusSchema,
    value: z.number().nullable(),
    unit: z.enum(['hours', 'per_week', 'ratio', 'per_change']),
    sampleSize: countSchema,
    sampleOf: z.enum(['changes', 'deployments', 'incidents', 'scenarios']),
    attribution: z.enum([
      'deployment_time',
      'merge_time',
      'observation_end',
      'snapshot',
    ]),
    trend: z.array(trendBucketSchema).nullable(),
  })
  .superRefine((metric, ctx) => {
    if (metric.status !== statusForSampleSize(metric.sampleSize)) {
      ctx.addIssue({
        code: 'custom',
        message: `status must be ${statusForSampleSize(metric.sampleSize)} for a sample size of ${metric.sampleSize}`,
        path: ['status'],
      });
    }
    if ((metric.status === 'ok') !== (metric.value !== null)) {
      ctx.addIssue({
        code: 'custom',
        message: 'value must be a number if status is ok and null otherwise',
        path: ['value'],
      });
    }
    const trend = metric.trend ?? [];
    for (let index = 1; index < trend.length; index++) {
      if (trend[index].from <= trend[index - 1].to) {
        ctx.addIssue({
          code: 'custom',
          message: 'trend buckets must be oldest first and must not overlap',
          path: ['trend', index, 'from'],
        });
      }
    }
  });

/** One metric of the dashboard response. */
export type Metric = z.infer<typeof metricSchema>;

/**
 * The value of one group of a comparison.
 *
 * @remarks
 * A group appears only in an available comparison, so its sample size is at
 * least {@link MIN_SAMPLE_SIZE} (FR-014).
 */
export const groupSchema = z.object({
  value: z.number(),
  sampleSize: z.number().int().min(MIN_SAMPLE_SIZE),
});

/** The value of one group of a comparison. */
export type Group = z.infer<typeof groupSchema>;

/**
 * The comparison of AI-assisted and other changes under one metric (FR-014).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Comparison".
 * The comparison is `available` only if both groups have a sample of at least
 * {@link MIN_SAMPLE_SIZE} under the metric's own attribution rule; otherwise
 * it is `no_comparison_group`, with the reason and both sample sizes.
 */
export const comparisonSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    aiAssisted: groupSchema,
    other: groupSchema,
  }),
  z
    .object({
      status: z.literal('no_comparison_group'),
      reason: z.string().min(1),
      sampleSizes: z.object({
        aiAssisted: countSchema,
        other: countSchema,
      }),
    })
    .refine(
      ({ sampleSizes }) =>
        Math.min(sampleSizes.aiAssisted, sampleSizes.other) < MIN_SAMPLE_SIZE,
      {
        message: `at least one group must be below a sample size of ${MIN_SAMPLE_SIZE}`,
        path: ['sampleSizes'],
      },
    ),
]);

/** The comparison of AI-assisted and other changes under one metric. */
export type Comparison = z.infer<typeof comparisonSchema>;

/**
 * The kinds of data quality problem that the dashboard reports.
 *
 * @remarks
 * List: specs/001-delivery-metrics/contracts/dashboard-api.md,
 * "`GET /api/v1/dashboard`".
 */
export const dataQualityCodeSchema = z.enum([
  'deployment_record_missing',
  'deployment_record_invalid',
  'unplanned_deployment_not_incident',
  'incident_missing_deployment',
  'incident_unknown_deployment',
  'ai_review_result_unreadable',
  'traceability_report_unavailable',
  'unknown_scenario_id_in_tests',
]);

/** A kind of data quality problem. */
export type DataQualityCode = z.infer<typeof dataQualityCodeSchema>;
