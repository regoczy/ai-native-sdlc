import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { MetricDefinition } from '@ai-native-sdlc/metrics';

/**
 * Shows the published definition of a metric in place, opened with one
 * interaction from its metric card (FR-006).
 *
 * @remarks
 * The panel is a disclosure: it is closed at first, and one click, or Enter or
 * Space on its summary, opens it without leaving the page (spec.md US1-AS3).
 * It shows the calculation, the counted events, the window attribution rule,
 * the known limitations, and the minimum sample size of the definition that
 * `libs/metrics` exports.
 */
@Component({
  selector: 'app-definition-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './definition-panel.component.html',
})
export class DefinitionPanelComponent {
  /** The published definition of the metric, from `libs/metrics`. */
  readonly definition = input.required<MetricDefinition>();
}
