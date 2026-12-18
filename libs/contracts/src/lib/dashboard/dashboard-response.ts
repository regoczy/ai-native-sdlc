import { z } from 'zod';
import { commitShaSchema, scenarioIdSchema } from '../traceability-report';
import {
  comparisonSchema,
  dashboardMetaSchema,
  dataQualityCodeSchema,
  metricSchema,
  trendBucketSchema,
} from './metric';

/** The most references that one data-quality warning lists. */
export const MAX_DATA_QUALITY_REFS = 20;

/** A count of items: an integer of 0 or more. */
const countSchema = z.number().int().min(0);

/**
 * The trend of a windowed metric: an array, never `null`.
 *
 * @remarks
 * Only scenario coverage, a snapshot of main, has no trend
 * (contracts/dashboard-api.md). The order rules stay those of
 * {@link metricSchema}.
 */
const windowedTrend = z.array(trendBucketSchema);

/**
 * The attribution of every delivery metric: the deployment time (plan.md
 * "Window attribution").
 */
const deploymentTime = z.literal('deployment_time');

/**
 * The deployment frequency metric.
 *
 * @remarks
 * Its trend buckets hold the number of deployments, so `lowSample` is always
 * `false` (contracts/dashboard-api.md, "Trend").
 */
const deploymentFrequencySchema = metricSchema
  .safeExtend({
    unit: z.literal('per_week'),
    sampleOf: z.literal('deployments'),
    attribution: deploymentTime,
    trend: windowedTrend,
  })
  .superRefine((metric, ctx) => {
    metric.trend.forEach((bucket, index) => {
      if (bucket.lowSample) {
        ctx.addIssue({
          code: 'custom',
          message: 'lowSample must be false for deployment frequency',
          path: ['trend', index, 'lowSample'],
        });
      }
    });
  });

/**
 * The five DORA delivery metrics of the dashboard response (FR-001).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md and plan.md
 * "Window attribution". Every delivery metric is attributed by deployment
 * time and has a trend array, and the unit and counted items of each metric
 * are fixed.
 */
export const deliverySchema = z.object({
  changeLeadTime: metricSchema.safeExtend({
    unit: z.literal('hours'),
    sampleOf: z.literal('changes'),
    attribution: deploymentTime,
    trend: windowedTrend,
  }),
  deploymentFrequency: deploymentFrequencySchema,
  failedDeploymentRecoveryTime: metricSchema.safeExtend({
    unit: z.literal('hours'),
    sampleOf: z.literal('incidents'),
    attribution: deploymentTime,
    trend: windowedTrend,
  }),
  changeFailRate: metricSchema.safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('deployments'),
    attribution: deploymentTime,
    trend: windowedTrend,
  }),
  deploymentReworkRate: metricSchema.safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('deployments'),
    attribution: deploymentTime,
    trend: windowedTrend,
  }),
});

/** The delivery section of the dashboard response. */
export type Delivery = z.infer<typeof deliverySchema>;

/**
 * The attribution of the AI workflow metrics and the spec reference share:
 * the merge time (plan.md "Window attribution").
 */
const mergeTime = z.literal('merge_time');

/**
 * The follow-up fix rate metric.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md and plan.md
 * "Follow-up fix rate and unfinished observation periods". It is attributed
 * by the end of the observation period. `underObservation` counts the changes
 * whose observation period has not ended at `asOf` and how many of them
 * already have a fix; they are never part of the rate.
 */
const followUpFixRateSchema = metricSchema
  .safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('changes'),
    attribution: z.literal('observation_end'),
    trend: windowedTrend,
    underObservation: z.object({
      count: countSchema,
      alreadyFixed: countSchema,
    }),
  })
  .refine(
    ({ underObservation }) =>
      underObservation.alreadyFixed <= underObservation.count,
    {
      message: 'alreadyFixed must not be more than count',
      path: ['underObservation', 'alreadyFixed'],
    },
  );

/**
 * The AI workflow metrics of the dashboard response (FR-008 to FR-012).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md and plan.md
 * "Window attribution". Every metric counts changes and is attributed by
 * merge time, except the follow-up fix rate, which is attributed by the end
 * of the observation period. Every metric has a trend array.
 * `aiAssistedShare.count` is the number of
 * AI-assisted changes in its sample, so it is not more than `sampleSize`.
 * `reviewFixRounds.max` and the counts by severity and of escaped findings
 * are given whatever the status; which changes they count belongs to the
 * producer.
 */
export const aiWorkflowSchema = z.object({
  aiAssistedShare: metricSchema
    .safeExtend({
      unit: z.literal('ratio'),
      sampleOf: z.literal('changes'),
      attribution: mergeTime,
      trend: windowedTrend,
      count: countSchema,
    })
    .refine((metric) => metric.count <= metric.sampleSize, {
      message: 'count must not be more than sampleSize',
      path: ['count'],
    }),
  aiReviewFindings: metricSchema.safeExtend({
    unit: z.literal('per_change'),
    sampleOf: z.literal('changes'),
    attribution: mergeTime,
    trend: windowedTrend,
    bySeverity: z.object({
      high: countSchema,
      medium: countSchema,
      low: countSchema,
      unspecified: countSchema,
    }),
  }),
  reviewFixRounds: metricSchema.safeExtend({
    unit: z.literal('per_change'),
    sampleOf: z.literal('changes'),
    attribution: mergeTime,
    trend: windowedTrend,
    max: countSchema.nullable(),
  }),
  aiReviewEscapeRate: metricSchema.safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('changes'),
    attribution: mergeTime,
    trend: windowedTrend,
    findingCount: countSchema,
  }),
  followUpFixRate: followUpFixRateSchema,
});

/** The AI workflow section of the dashboard response. */
export type AiWorkflow = z.infer<typeof aiWorkflowSchema>;

/**
 * The traceability metrics of the dashboard response (FR-013).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md and plan.md
 * "Window attribution". The spec reference share counts changes by merge
 * time and has a trend array. Scenario coverage is a snapshot of main, not windowed, so its trend
 * is always `null`; `snapshot` names the commit and the creation time of the
 * traceability report it describes, and is `null` before the first report.
 * `uncoveredScenarioIds` uses the scenario ID format of the traceability
 * report.
 */
export const traceabilitySchema = z.object({
  specReferenceShare: metricSchema.safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('changes'),
    attribution: mergeTime,
    trend: windowedTrend,
  }),
  scenarioCoverage: metricSchema.safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('scenarios'),
    attribution: z.literal('snapshot'),
    trend: z.null(),
    snapshot: z
      .object({
        commitSha: commitShaSchema,
        generatedAt: z.iso.datetime(),
      })
      .nullable(),
    uncoveredScenarioIds: z.array(scenarioIdSchema),
  }),
});

/** The traceability section of the dashboard response. */
export type Traceability = z.infer<typeof traceabilitySchema>;

/**
 * The comparison section of the dashboard response: AI-assisted and other
 * changes (FR-014, FR-016).
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Comparison".
 * Each metric is compared on its own, under its own attribution rule, and
 * can be `available` while the other is not (see {@link comparisonSchema}).
 * `note` states that the comparison shows correlation, not cause; its text
 * belongs to the producer.
 */
export const comparisonSectionSchema = z.object({
  changeLeadTime: comparisonSchema,
  followUpFixRate: comparisonSchema,
  note: z.string().min(1),
});

/** The comparison section of the dashboard response. */
export type ComparisonSection = z.infer<typeof comparisonSectionSchema>;

/**
 * The context values of the dashboard response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md.
 * `botChangesExcluded` counts the bot changes merged in the window (FR-021).
 * `awaitingDeployment` lists the numbers of all non-bot pull requests that are
 * merged but not deployed at `asOf`, each once, and is not windowed.
 * `openIncidents` counts all incidents open at `asOf` and is not windowed.
 * `changesWithoutAiReview` counts the non-bot changes merged in the window
 * that are not reviewed, and `changesWithIncompleteAiReviewData` the reviewed
 * changes merged in the window with incomplete AI review data (data-model.md
 * "Derived values").
 */
export const dashboardContextSchema = z.object({
  botChangesExcluded: countSchema,
  awaitingDeployment: z
    .array(z.number().int().min(1))
    .refine((numbers) => new Set(numbers).size === numbers.length, {
      message: 'awaitingDeployment must list each pull request once',
    }),
  changesWithoutAiReview: countSchema,
  changesWithIncompleteAiReviewData: countSchema,
  openIncidents: countSchema,
});

/** The context values of the dashboard response. */
export type DashboardContext = z.infer<typeof dashboardContextSchema>;

/**
 * One data-quality warning of the dashboard response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md. `count` is
 * the number of affected items, and `refs` names at most
 * {@link MAX_DATA_QUALITY_REFS} of them, for example `deploy-57` or `#142`.
 * A warning exists only for a problem that occurs, so `count` is at least 1.
 * Which items a warning counts, and the order of `refs`, belong to the
 * producer (contracts/dashboard-api.md, "Data quality").
 */
export const dataQualityWarningSchema = z
  .object({
    code: dataQualityCodeSchema,
    count: z.number().int().min(1),
    refs: z.array(z.string().min(1)).max(MAX_DATA_QUALITY_REFS),
  })
  .refine((warning) => warning.refs.length <= warning.count, {
    message: 'refs must not name more items than count',
    path: ['refs'],
  });

/** One data-quality warning of the dashboard response. */
export type DataQualityWarning = z.infer<typeof dataQualityWarningSchema>;

/**
 * The response of `GET /api/v1/dashboard`.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md,
 * "`GET /api/v1/dashboard`". `dataQuality` has one warning per code.
 */
export const dashboardResponseSchema = z.object({
  meta: dashboardMetaSchema,
  delivery: deliverySchema,
  aiWorkflow: aiWorkflowSchema,
  traceability: traceabilitySchema,
  comparison: comparisonSectionSchema,
  context: dashboardContextSchema,
  dataQuality: z
    .array(dataQualityWarningSchema)
    .refine(
      (warnings) =>
        new Set(warnings.map((warning) => warning.code)).size ===
        warnings.length,
      { message: 'dataQuality must have one warning per code' },
    ),
});

/** The response of `GET /api/v1/dashboard`. */
export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;
