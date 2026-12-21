import {
  ChangeDetectionStrategy,
  Component,
  inject,
  linkedSignal,
} from '@angular/core';
import type { DashboardMeta } from '@ai-native-sdlc/contracts';
import { AiWorkflowSectionComponent } from './ai-workflow-section.component';
import { ComparisonSectionComponent } from './comparison-section.component';
import { ContextPanelComponent } from './context-panel.component';
import { DashboardService } from './dashboard.service';
import { DeliverySectionComponent } from './delivery-section.component';
import { FreshnessComponent } from './freshness.component';
import { TraceabilitySectionComponent } from './traceability-section.component';
import { WindowSelectorComponent } from './window-selector.component';

/**
 * The public dashboard page: the header and the state of the dashboard data.
 *
 * @remarks
 * The header names the product and the repository from the response, states
 * that all times are UTC, and shows when the data was last updated, with a
 * warning when it is stale. The window selector above the content keeps the
 * selected window in the query parameter `?window=`. Once the data of the
 * selected window has arrived, the delivery section shows the five delivery
 * metrics, the AI workflow section shows the five AI workflow metrics, the
 * traceability section shows the spec reference share and scenario coverage,
 * the comparison section compares AI-assisted and other changes, and the
 * context panel shows the context of the metrics and the data-quality
 * warnings. The other sections of the page are added by later tasks of spec
 * 001.
 */
@Component({
  selector: 'app-dashboard-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FreshnessComponent,
    WindowSelectorComponent,
    DeliverySectionComponent,
    AiWorkflowSectionComponent,
    TraceabilitySectionComponent,
    ComparisonSectionComponent,
    ContextPanelComponent,
  ],
  templateUrl: './dashboard.page.html',
  providers: [DashboardService],
})
export class DashboardPage {
  /** The dashboard data and its loading state. */
  protected readonly dashboard = inject(DashboardService);

  /**
   * The metadata of the last successful response.
   *
   * @remarks
   * Kept while the data of another window loads, so that the header does not
   * disappear when the visitor changes the window.
   */
  protected readonly meta = linkedSignal<
    DashboardMeta | undefined,
    DashboardMeta | undefined
  >({
    source: () => this.dashboard.data()?.meta,
    computation: (meta, previous) => meta ?? previous?.value,
  });
}
