import {
  ApplicationRef,
  createComponent,
  EnvironmentInjector,
} from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Metric } from '@ai-native-sdlc/contracts';
import {
  failedDeploymentRecoveryTimeDefinition,
  type MetricDefinition,
} from '@ai-native-sdlc/metrics';
import {
  formatMetricValue,
  formatSampleSize,
  MetricCardComponent,
} from './metric-card.component';

describe('formatMetricValue', () => {
  it('shows hours with at most one decimal', () => {
    expect(formatMetricValue(18.46, 'hours')).toBe('18.5 h');
    expect(formatMetricValue(3, 'hours')).toBe('3 h');
    expect(formatMetricValue(1234.5, 'hours')).toBe('1,234.5 h');
  });

  it('shows deployments per week', () => {
    expect(formatMetricValue(4.666, 'per_week')).toBe('4.7 per week');
  });

  it('shows a ratio as a percentage', () => {
    expect(formatMetricValue(0.125, 'ratio')).toBe('12.5%');
    expect(formatMetricValue(0, 'ratio')).toBe('0%');
    expect(formatMetricValue(1, 'ratio')).toBe('100%');
  });

  it('shows a mean per change', () => {
    expect(formatMetricValue(1.25, 'per_change')).toBe('1.3 per change');
  });

  it('shows a positive value that would round to zero as below the smallest step', () => {
    // A recovery time of two minutes.
    expect(formatMetricValue(2 / 60, 'hours')).toBe('<0.1 h');
    expect(formatMetricValue(0.04, 'per_week')).toBe('<0.1 per week');
    expect(formatMetricValue(0.0004, 'ratio')).toBe('<0.1%');
    expect(formatMetricValue(0.01, 'per_change')).toBe('<0.1 per change');
  });

  it('rounds a value of at least half the smallest step up to it', () => {
    expect(formatMetricValue(0.05, 'hours')).toBe('0.1 h');
    expect(formatMetricValue(0.0005, 'ratio')).toBe('0.1%');
  });

  it('shows zero as zero', () => {
    expect(formatMetricValue(0, 'hours')).toBe('0 h');
    expect(formatMetricValue(0, 'per_change')).toBe('0 per change');
  });
});

describe('formatSampleSize', () => {
  it('names what the sample counts, in the singular for one item', () => {
    expect(formatSampleSize(1, 'incidents')).toBe('1 incident');
    expect(formatSampleSize(12, 'deployments')).toBe('12 deployments');
    expect(formatSampleSize(0, 'changes')).toBe('0 changes');
    expect(formatSampleSize(2, 'scenarios')).toBe('2 scenarios');
  });
});

describe('MetricCardComponent', () => {
  let fixture: ComponentFixture<MetricCardComponent>;

  /** A metric with the status that its sample size gives. */
  const metricOf = (fields: Partial<Metric>): Metric => ({
    status: 'ok',
    value: 0.25,
    unit: 'ratio',
    sampleSize: 8,
    sampleOf: 'deployments',
    attribution: 'deployment_time',
    trend: [],
    ...fields,
  });

  const definitionOf = (fields: Partial<MetricDefinition>) => ({
    ...failedDeploymentRecoveryTimeDefinition,
    ...fields,
  });

  /** Renders the card and returns its element. */
  const render = (
    metric: Metric,
    definition: MetricDefinition = failedDeploymentRecoveryTimeDefinition,
    noDataText = 'no resolved incidents in this period',
  ) => {
    fixture = TestBed.createComponent(MetricCardComponent);
    fixture.componentRef.setInput('metric', metric);
    fixture.componentRef.setInput('definition', definition);
    fixture.componentRef.setInput('noDataText', noDataText);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const text = (card: HTMLElement, selector: string) =>
    card.querySelector(selector)?.textContent?.trim();

  it('shows the name of the metric as a heading', () => {
    const card = render(metricOf({}));

    expect(text(card, 'h3')).toBe('Failed deployment recovery time');
  });

  it('labels a DORA metric "DORA"', () => {
    const card = render(metricOf({}), definitionOf({ origin: 'dora' }));

    expect(text(card, '.metric-card__origin')).toBe('DORA');
  });

  it('labels a project-specific metric "Project-specific"', () => {
    const card = render(
      metricOf({}),
      definitionOf({ origin: 'project_specific' }),
    );

    expect(text(card, '.metric-card__origin')).toBe('Project-specific');
  });

  it('shows the value formatted by its unit and the sample size', () => {
    const card = render(
      metricOf({
        value: 18.46,
        unit: 'hours',
        sampleSize: 7,
        sampleOf: 'incidents',
      }),
    );

    expect(text(card, '.metric-card__value')).toBe('18.5 h');
    expect(text(card, '.metric-card__sample')).toBe('Sample size: 7 incidents');
    expect(card.querySelector('.metric-card__status')).toBeNull();
  });

  it('flags a sample below 5 as "insufficient data" with the sample size and no value', () => {
    const card = render(
      metricOf({
        status: 'insufficient_data',
        value: null,
        unit: 'hours',
        sampleSize: 1,
        sampleOf: 'incidents',
      }),
    );

    expect(text(card, '.metric-card__status')).toBe('insufficient data');
    expect(text(card, '.metric-card__sample')).toBe('Sample size: 1 incident');
    expect(card.querySelector('.metric-card__value')).toBeNull();
  });

  it('shows the text of the caller for no data, with the sample size and no value', () => {
    const card = render(
      metricOf({
        status: 'no_data',
        value: null,
        sampleSize: 0,
        sampleOf: 'deployments',
      }),
      failedDeploymentRecoveryTimeDefinition,
      'no deployments in this period',
    );

    expect(text(card, '.metric-card__status')).toBe(
      'no deployments in this period',
    );
    expect(text(card, '.metric-card__sample')).toBe(
      'Sample size: 0 deployments',
    );
    expect(card.querySelector('.metric-card__value')).toBeNull();
  });

  it('opens the definition of its metric in place with one click (FR-006)', () => {
    const card = render(metricOf({}));
    const panel = card.querySelector('details') as HTMLDetailsElement;

    expect(panel.open).toBe(false);
    (card.querySelector('summary') as HTMLElement).click();

    expect(panel.open).toBe(true);
    expect(text(card, '.definition-panel__calculation')).toBe(
      failedDeploymentRecoveryTimeDefinition.calculation,
    );
  });

  it('shows the content that the caller places in it between the sample size and the definition', () => {
    const chart = document.createElement('p');
    chart.className = 'projected-chart';
    const card = createComponent(MetricCardComponent, {
      environmentInjector: TestBed.inject(EnvironmentInjector),
      projectableNodes: [[chart]],
    });
    card.setInput('metric', metricOf({}));
    card.setInput('definition', failedDeploymentRecoveryTimeDefinition);
    card.setInput('noDataText', 'no resolved incidents in this period');
    const app = TestBed.inject(ApplicationRef);
    app.attachView(card.hostView);
    card.changeDetectorRef.detectChanges();

    const children = [
      ...(card.location.nativeElement as HTMLElement).querySelectorAll(
        'article > *',
      ),
    ].map((child) => child.className || child.tagName.toLowerCase());
    expect(children.slice(-3)).toEqual([
      'metric-card__sample',
      'projected-chart',
      'app-definition-panel',
    ]);

    app.detachView(card.hostView);
    card.destroy();
  });

  it('follows a change of the metric', () => {
    render(metricOf({ status: 'no_data', value: null, sampleSize: 0 }));

    fixture.componentRef.setInput('metric', metricOf({ value: 0.5 }));
    fixture.detectChanges();

    const card = fixture.nativeElement as HTMLElement;
    expect(text(card, '.metric-card__value')).toBe('50%');
    expect(card.querySelector('.metric-card__status')).toBeNull();
  });
});
