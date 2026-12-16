import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type ParamMap } from '@angular/router';
import {
  DEFAULT_WINDOW_DAYS,
  windowDaysSchema,
  windowQuerySchema,
  type WindowDays,
} from '@ai-native-sdlc/contracts';
import { DashboardService } from './dashboard.service';

/** The name of the query parameter that holds the selected window. */
export const WINDOW_QUERY_PARAMETER = 'window';

/**
 * Reads the selected window from the query parameters of the page.
 *
 * @remarks
 * The value follows the `window` rules of the dashboard endpoint
 * (contracts/dashboard-api.md, "Common rules"). A missing value means 30 days
 * (FR-002). A value the endpoint would reject, such as an unknown, empty, or
 * repeated one, also gives 30 days, so that a hand-edited link still opens the
 * dashboard.
 *
 * @param params - The query parameters of the page.
 * @returns The selected window in days.
 */
export function windowFromQuery(params: ParamMap): WindowDays {
  const values = params.getAll(WINDOW_QUERY_PARAMETER);
  const query = windowQuerySchema.safeParse({
    [WINDOW_QUERY_PARAMETER]: values.length > 1 ? values : values[0],
  });
  return query.success ? query.data.window : DEFAULT_WINDOW_DAYS;
}

/**
 * Lets the visitor choose the time window of the dashboard: 7, 30, or 90 days.
 *
 * @remarks
 * The query parameter `?window=` is the source of the selection (research.md
 * R16), so a link or a reload opens the same window. Choosing a window changes
 * the query parameter; every change of the query parameter, also by the back
 * button of the browser, selects the window in the {@link DashboardService} of
 * the page. Without the query parameter the window is 30 days (FR-002).
 */
@Component({
  selector: 'app-window-selector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './window-selector.component.html',
})
export class WindowSelectorComponent {
  readonly #route = inject(ActivatedRoute);
  readonly #router = inject(Router);

  /** The dashboard data of the page, which holds the selected window. */
  protected readonly dashboard = inject(DashboardService);

  /** The windows the visitor can choose, shortest first. */
  protected readonly windows: readonly WindowDays[] =
    windowDaysSchema.options.map((option) => option.value);

  constructor() {
    this.#route.queryParamMap
      .pipe(takeUntilDestroyed())
      .subscribe((params) =>
        this.dashboard.selectWindow(windowFromQuery(params)),
      );
  }

  /**
   * Puts the chosen window into the query parameter of the page.
   *
   * @remarks
   * The navigation adds a history entry and keeps the other query parameters.
   * The window is selected when the query parameter has changed.
   *
   * @param days - The window the visitor chose.
   */
  protected choose(days: WindowDays): void {
    void this.#router.navigate([], {
      relativeTo: this.#route,
      queryParams: { [WINDOW_QUERY_PARAMETER]: days },
      queryParamsHandling: 'merge',
    });
  }
}
