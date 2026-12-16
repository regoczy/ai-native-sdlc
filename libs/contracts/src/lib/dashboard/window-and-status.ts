/**
 * The minimum sample size below which a metric is flagged as insufficient
 * data (FR-005).
 */
export const MIN_SAMPLE_SIZE = 5;

/** The lengths of a time window in days, shortest first (FR-002). */
export const WINDOW_DAYS = [7, 30, 90] as const;

/** The length of a time window in days: 7, 30, or 90. */
export type WindowDays = (typeof WINDOW_DAYS)[number];

/** The window of the dashboard when the request names none (FR-002). */
export const DEFAULT_WINDOW_DAYS = 30 satisfies WindowDays;

/** Whether a metric has a value, too small a sample, or no data (FR-005). */
export const METRIC_STATUSES = ['ok', 'insufficient_data', 'no_data'] as const;

/** The status of a metric. */
export type MetricStatus = (typeof METRIC_STATUSES)[number];

/**
 * Reads the window from the value of the query parameter `window`.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Common rules".
 * A missing value means {@link DEFAULT_WINDOW_DAYS}. The text `7`, `30`, or
 * `90` gives that window. Any other value, an empty one, or a repeated
 * parameter (an array) is invalid.
 *
 * @param value - The value of the parameter as the query parser gives it:
 *   `undefined` when it is missing, a text, or an array of texts.
 * @returns The window in days, or `undefined` if the value is invalid.
 */
export function windowDaysFromQuery(value: unknown): WindowDays | undefined {
  if (value === undefined) {
    return DEFAULT_WINDOW_DAYS;
  }
  return WINDOW_DAYS.find((days) => value === String(days));
}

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
