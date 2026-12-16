import { httpResource } from '@angular/common/http';
import { computed, Injectable, signal } from '@angular/core';
import type { DashboardResponse } from '@ai-native-sdlc/contracts';
import {
  DEFAULT_WINDOW_DAYS,
  type WindowDays,
} from '@ai-native-sdlc/contracts/without-zod';

/** The path of the dashboard endpoint (contracts/dashboard-api.md). */
export const DASHBOARD_URL = '/api/v1/dashboard';

/**
 * Loads the dashboard data of the selected window.
 *
 * @remarks
 * One request loads the whole dashboard (research.md R16). A new request
 * starts only when the selected window changes; a request still running for
 * the previous window is cancelled. The state is exposed as signals: loading,
 * failed, and the data of the last finished request.
 *
 * The service is provided by the dashboard page, so its state lives as long as
 * the page.
 */
@Injectable()
export class DashboardService {
  readonly #window = signal<WindowDays>(DEFAULT_WINDOW_DAYS);

  readonly #response = httpResource<DashboardResponse>(() => ({
    url: DASHBOARD_URL,
    params: { window: this.#window() },
  }));

  /** The selected window in days; 30 until another window is selected. */
  readonly window = this.#window.asReadonly();

  /** Whether the request of the selected window is still running. */
  readonly loading = computed(() => this.#response.isLoading());

  /** Whether the request of the selected window failed. */
  readonly failed = computed(() => this.#response.error() !== undefined);

  /** The dashboard data of the selected window, once its request succeeded. */
  readonly data = computed<DashboardResponse | undefined>(() =>
    this.#response.hasValue() ? this.#response.value() : undefined,
  );

  /**
   * Selects the window whose data the page shows.
   *
   * @param days - The window length; selecting the current window sends no
   * request.
   */
  selectWindow(days: WindowDays): void {
    this.#window.set(days);
  }
}
