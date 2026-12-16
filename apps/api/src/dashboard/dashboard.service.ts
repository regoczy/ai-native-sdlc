import type {
  DashboardMeta,
  DashboardResponse,
  WindowDays,
} from '@ai-native-sdlc/contracts';
import { MIN_SAMPLE_SIZE } from '@ai-native-sdlc/contracts';
import {
  computeDashboard,
  windowEndingAt,
  type Facts,
} from '@ai-native-sdlc/metrics';
import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../config/config';
import { APP_CONFIG } from '../config/config.module';
import { FactsRepository } from './facts.repository';

/** The length of a minute in milliseconds. */
const MINUTE_MS = 60 * 1000;

/**
 * The facts before the first succeeded collection run: none
 * (data-model.md, "Facts read for the dashboard").
 */
const NO_FACTS: Facts = {
  changes: [],
  aiReviewRounds: [],
  reviewFindings: [],
  changeFixLinks: [],
  deployments: [],
  deploymentCommits: [],
  incidents: [],
  acceptanceScenarios: [],
  traceabilitySnapshot: null,
};

/**
 * Whether the collected data is stale (FR-019).
 *
 * @param asOf - The finish time of the last succeeded collection run, or
 * `null` before the first one.
 * @param now - The time of the request.
 * @param refreshIntervalMinutes - The interval of the scheduled collection.
 * @returns `true` if `asOf` is older than twice the refresh interval; `false`
 * before the first succeeded run, because there is no collected data that
 * could be out of date (contracts/dashboard-api.md).
 */
export function isStale(
  asOf: Date | null,
  now: Date,
  refreshIntervalMinutes: number,
): boolean {
  return (
    asOf !== null &&
    now.getTime() - asOf.getTime() > 2 * refreshIntervalMinutes * MINUTE_MS
  );
}

/**
 * The `meta` object of the dashboard response.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md,
 * "`GET /api/v1/dashboard`". The window ends at `asOf`, or at the request
 * time before the first succeeded collection run.
 *
 * @param config - The configuration: product name, repository, and refresh
 * interval.
 * @param asOf - The finish time of the last succeeded collection run, or
 * `null` before the first one.
 * @param now - The time of the request.
 * @param days - The length of the window.
 * @returns The `meta` object.
 */
export function dashboardMeta(
  config: Pick<
    AppConfig,
    'productName' | 'githubRepository' | 'collectIntervalMinutes'
  >,
  asOf: Date | null,
  now: Date,
  days: WindowDays,
): DashboardMeta {
  const window = windowEndingAt(asOf ?? now, days);
  return {
    productName: config.productName,
    repository: config.githubRepository,
    timezone: 'UTC',
    asOf: asOf === null ? null : asOf.toISOString(),
    stale: isStale(asOf, now, config.collectIntervalMinutes),
    refreshIntervalMinutes: config.collectIntervalMinutes,
    minSampleSize: MIN_SAMPLE_SIZE,
    window: {
      days,
      from: window.from.toISOString(),
      to: window.to.toISOString(),
    },
    bucket: window.bucket,
  };
}

/**
 * Builds the response of `GET /api/v1/dashboard` from the stored facts.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md and
 * research.md R15. The metrics are calculated on every request by
 * `libs/metrics`; nothing is stored. The response describes the last
 * succeeded collection run, also when later runs failed (FR-020).
 */
@Injectable()
export class DashboardService {
  /**
   * @param config - The validated configuration.
   * @param facts - Reads `asOf` and the facts.
   */
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly facts: FactsRepository,
  ) {}

  /**
   * The dashboard for one window.
   *
   * @param days - The length of the window.
   * @returns The response; before the first succeeded collection run its
   * `asOf` is `null` and every metric has status `no_data`.
   */
  async dashboard(days: WindowDays): Promise<DashboardResponse> {
    const now = new Date();
    const snapshot = await this.facts.read();
    const asOf = snapshot?.asOf ?? null;
    return {
      meta: dashboardMeta(this.config, asOf, now, days),
      ...computeDashboard(snapshot?.facts ?? NO_FACTS, asOf ?? now, days),
    };
  }
}
