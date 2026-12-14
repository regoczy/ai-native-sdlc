import type { Metric, MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts';

/**
 * Whether a metric follows DORA's published definition or is specific to
 * this project.
 *
 * @remarks
 * The five delivery metrics are `dora`; the AI workflow and traceability
 * metrics are `project_specific` and labelled as such (spec.md "Metric
 * definitions").
 */
export type MetricOrigin = 'dora' | 'project_specific';

/**
 * The point in time by which a metric's items are assigned to a window, as the
 * dashboard response names it.
 */
export type MetricAttribution = Metric['attribution'];

/**
 * The published definition of a metric (FR-006).
 *
 * @remarks
 * Spec entity "Metric Definition". Each metric exports its definition next to
 * its calculation, so that both change in the same pull request. The page
 * imports the definitions; they are not part of the API response
 * (contracts/dashboard-api.md).
 */
export interface MetricDefinition {
  /** The name shown to visitors, for example "Change lead time". */
  readonly name: string;
  /** How the value is calculated. */
  readonly calculation: string;
  /** Which events count, and which are left out. */
  readonly countedEvents: string;
  /** How the metric's items are assigned to a window (plan.md "Window attribution"). */
  readonly attribution: {
    /** The attribution as the dashboard response names it. */
    readonly basis: MetricAttribution;
    /** The rule in words, for example "Time of the change's first production deployment". */
    readonly rule: string;
  };
  /** The known limitations of the metric. */
  readonly limitations: readonly string[];
  /** The sample size below which the metric shows no value (FR-005). */
  readonly minSampleSize: typeof MIN_SAMPLE_SIZE;
  /** Whether the metric is a DORA metric or project-specific. */
  readonly origin: MetricOrigin;
}
