import { z } from 'zod';
import {
  dashboardMetaSchema,
  dataQualityCodeSchema,
  metricSchema,
} from './metric';

/** The most references that one data-quality warning lists. */
export const MAX_DATA_QUALITY_REFS = 20;

/** A count of items: an integer of 0 or more. */
const countSchema = z.number().int().min(0);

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
  })
  .superRefine((metric, ctx) => {
    (metric.trend ?? []).forEach((bucket, index) => {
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
 * time, and the unit and counted items of each metric are fixed.
 */
export const deliverySchema = z.object({
  changeLeadTime: metricSchema.safeExtend({
    unit: z.literal('hours'),
    sampleOf: z.literal('changes'),
    attribution: deploymentTime,
  }),
  deploymentFrequency: deploymentFrequencySchema,
  failedDeploymentRecoveryTime: metricSchema.safeExtend({
    unit: z.literal('hours'),
    sampleOf: z.literal('incidents'),
    attribution: deploymentTime,
  }),
  changeFailRate: metricSchema.safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('deployments'),
    attribution: deploymentTime,
  }),
  deploymentReworkRate: metricSchema.safeExtend({
    unit: z.literal('ratio'),
    sampleOf: z.literal('deployments'),
    attribution: deploymentTime,
  }),
});

/** The delivery section of the dashboard response. */
export type Delivery = z.infer<typeof deliverySchema>;

/**
 * The context values of the dashboard response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md.
 * `botChangesExcluded` counts the bot changes merged in the window (FR-021).
 * `awaitingDeployment` lists the numbers of all non-bot pull requests that are
 * merged but not deployed at `asOf`, each once, and is not windowed.
 * `openIncidents` counts all incidents open at `asOf` and is not windowed. T058 adds the context values of the AI workflow.
 */
export const dashboardContextSchema = z.object({
  botChangesExcluded: countSchema,
  awaitingDeployment: z
    .array(z.number().int().min(1))
    .refine((numbers) => new Set(numbers).size === numbers.length, {
      message: 'awaitingDeployment must list each pull request once',
    }),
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
 * "`GET /api/v1/dashboard`". This first part has `meta`, `delivery`, the
 * delivery context values, and `dataQuality`, with one warning per code.
 * T058 adds `aiWorkflow`, `traceability`, `comparison`, and the remaining
 * context values.
 */
export const dashboardResponseSchema = z.object({
  meta: dashboardMetaSchema,
  delivery: deliverySchema,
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
