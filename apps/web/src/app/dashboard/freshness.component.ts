import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import type { DashboardMeta } from '@ai-native-sdlc/contracts';
import { formatUtcTime } from './utc-time';

/**
 * Shows when the data was last updated, and a warning when it is stale
 * (FR-019, FR-020).
 *
 * @remarks
 * "Last updated" is `asOf`, the completion time of the last successful
 * collection run, so a failed run does not change it. The page shows it to the
 * minute; the `datetime` attribute holds the exact time. The API decides
 * whether the data is stale (contracts/dashboard-api.md); the component does
 * not compare times itself. Before the first successful run there is no time
 * to show and no data that could be stale, and a text says so.
 */
@Component({
  selector: 'app-freshness',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './freshness.component.html',
})
export class FreshnessComponent {
  /** The metadata of the dashboard response. */
  readonly meta =
    input.required<
      Pick<DashboardMeta, 'asOf' | 'stale' | 'refreshIntervalMinutes'>
    >();

  /**
   * The time of the last successful collection, exact and as the page shows
   * it; `null` before the first one.
   */
  protected readonly lastUpdated = computed(() => {
    const { asOf } = this.meta();
    return asOf === null ? null : { exact: asOf, text: formatUtcTime(asOf) };
  });
}
