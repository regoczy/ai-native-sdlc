import { dashboardResponseSchema } from '@ai-native-sdlc/contracts';
import { describe, expect, it, vi } from 'vitest';
import { TEST_CONFIG } from '../config/testing';
import { dashboardMeta, DashboardService, isStale } from './dashboard.service';
import type { FactsRepository, FactsSnapshot } from './facts.repository';

const AS_OF = new Date('2026-12-01T12:00:00Z');

/** A time `minutes` after {@link AS_OF}. */
function after(minutes: number, extraMs = 0): Date {
  return new Date(AS_OF.getTime() + minutes * 60_000 + extraMs);
}

describe('isStale', () => {
  it('is false while asOf is at most twice the refresh interval old', () => {
    expect(isStale(AS_OF, AS_OF, 60)).toBe(false);
    expect(isStale(AS_OF, after(120), 60)).toBe(false);
  });

  it('is true once asOf is older than twice the refresh interval', () => {
    expect(isStale(AS_OF, after(120, 1), 60)).toBe(true);
    expect(isStale(AS_OF, after(61), 30)).toBe(true);
  });

  it('is false before the first succeeded collection run', () => {
    expect(isStale(null, after(10_000), 60)).toBe(false);
  });
});

describe('dashboardMeta', () => {
  it('takes the product, the repository, and the interval from the configuration and ends the window at asOf', () => {
    expect(dashboardMeta(TEST_CONFIG, AS_OF, after(30), 30)).toEqual({
      productName: 'Delivery Metrics',
      repository: 'owner/name',
      timezone: 'UTC',
      asOf: '2026-12-01T12:00:00.000Z',
      stale: false,
      refreshIntervalMinutes: 60,
      minSampleSize: 5,
      window: {
        days: 30,
        from: '2026-11-02T00:00:00.000Z',
        to: '2026-12-01T12:00:00.000Z',
      },
      bucket: 'day',
    });
  });

  it('has weekly buckets for the 90-day window', () => {
    const meta = dashboardMeta(TEST_CONFIG, AS_OF, AS_OF, 90);

    expect(meta.window.from).toBe('2026-09-03T00:00:00.000Z');
    expect(meta.bucket).toBe('week');
  });

  it('ends the window at the request time before the first succeeded run', () => {
    const now = after(5);

    const meta = dashboardMeta(TEST_CONFIG, null, now, 7);

    expect(meta.asOf).toBeNull();
    expect(meta.stale).toBe(false);
    expect(meta.window).toEqual({
      days: 7,
      from: '2026-11-25T00:00:00.000Z',
      to: now.toISOString(),
    });
  });
});

describe('DashboardService', () => {
  /** A service whose repository returns `snapshot`. */
  function serviceReading(snapshot: FactsSnapshot | null): DashboardService {
    const repository = { read: vi.fn().mockResolvedValue(snapshot) };
    return new DashboardService(
      TEST_CONFIG,
      repository as unknown as FactsRepository,
    );
  }

  it('answers with no data and no asOf before the first succeeded run', async () => {
    const response = await serviceReading(null).dashboard(30);

    expect(dashboardResponseSchema.parse(response)).toEqual(response);
    expect(response.meta.asOf).toBeNull();
    const metrics = [
      ...Object.values(response.delivery),
      ...Object.values(response.aiWorkflow),
      ...Object.values(response.traceability),
    ];
    expect(metrics).toHaveLength(12);
    for (const metric of metrics) {
      expect(metric.status).toBe('no_data');
    }
    expect(response.comparison.changeLeadTime.status).toBe(
      'no_comparison_group',
    );
    expect(response.comparison.followUpFixRate.status).toBe(
      'no_comparison_group',
    );
    expect(response.context).toEqual({
      botChangesExcluded: 0,
      awaitingDeployment: [],
      changesWithoutAiReview: 0,
      changesWithIncompleteAiReviewData: 0,
      openIncidents: 0,
    });
    expect(response.dataQuality).toEqual([]);
  });
});
