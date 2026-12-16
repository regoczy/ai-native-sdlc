import { TestBed } from '@angular/core/testing';
import {
  changeLeadTimeDefinition,
  type MetricDefinition,
} from '@ai-native-sdlc/metrics';
import { DefinitionPanelComponent } from './definition-panel.component';

describe('DefinitionPanelComponent (FR-006)', () => {
  /** Renders the panel and returns its element. */
  const render = (definition: MetricDefinition = changeLeadTimeDefinition) => {
    const fixture = TestBed.createComponent(DefinitionPanelComponent);
    fixture.componentRef.setInput('definition', definition);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const text = (panel: HTMLElement, selector: string) =>
    panel.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  const details = (panel: HTMLElement) =>
    panel.querySelector('details') as HTMLDetailsElement;

  it('is closed at first', () => {
    const panel = render();

    expect(details(panel).open).toBe(false);
    expect(text(panel, 'summary')).toBe('Definition');
  });

  it('opens with one click on its summary', () => {
    const panel = render();

    (panel.querySelector('summary') as HTMLElement).click();

    expect(details(panel).open).toBe(true);
  });

  it('shows the calculation, counted events, attribution rule, limitations, and minimum sample size', () => {
    const panel = render();

    expect(text(panel, '.definition-panel__calculation')).toBe(
      changeLeadTimeDefinition.calculation,
    );
    expect(text(panel, '.definition-panel__counted-events')).toBe(
      changeLeadTimeDefinition.countedEvents,
    );
    expect(text(panel, '.definition-panel__attribution')).toBe(
      "Time of the change's first production deployment",
    );
    expect(
      [...panel.querySelectorAll('.definition-panel__limitations li')].map(
        (item) => item.textContent?.trim(),
      ),
    ).toEqual([...changeLeadTimeDefinition.limitations]);
    expect(text(panel, '.definition-panel__min-sample-size')).toBe(
      '5. Below it, the metric shows "insufficient data" and no value.',
    );
  });

  it('names its terms', () => {
    const panel = render();

    expect(
      [...panel.querySelectorAll('dt')].map((term) => term.textContent?.trim()),
    ).toEqual([
      'Calculation',
      'Counted events',
      'Window attribution',
      'Known limitations',
      'Minimum sample size',
    ]);
  });

  it('shows every limitation as an item of its own', () => {
    const panel = render({
      ...changeLeadTimeDefinition,
      limitations: ['First limitation.', 'Second limitation.'],
    });

    expect(
      panel.querySelectorAll('.definition-panel__limitations li'),
    ).toHaveLength(2);
  });

  it('says that no limitation is known when the definition lists none', () => {
    const panel = render({ ...changeLeadTimeDefinition, limitations: [] });

    expect(text(panel, '.definition-panel__limitations')).toBe('None known.');
    expect(panel.querySelector('.definition-panel__limitations ul')).toBeNull();
  });
});
