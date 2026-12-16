import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Delivery, Metric, TrendBucket } from '@ai-native-sdlc/contracts';
import {
  DeliverySectionComponent,
  deliveryNoDataText,
} from './delivery-section.component';

/** A trend bucket of one day with a value. */
const bucketOf = (fields: Partial<TrendBucket>): TrendBucket => ({
  from: '2026-12-01',
  to: '2026-12-01',
  value: 2,
  sampleSize: 2,
  lowSample: true,
  partial: false,
  ...fields,
});

/**
 * A delivery metric with the status that its sample size gives, and one trend
 * bucket with the same value and sample.
 */
const metricOf = <
  Unit extends Metric['unit'],
  SampleOf extends Metric['sampleOf'],
>(
  unit: Unit,
  sampleOf: SampleOf,
  sampleSize: number,
  value: number,
): Metric & {
  unit: Unit;
  sampleOf: SampleOf;
  attribution: 'deployment_time';
} => {
  const status =
    sampleSize === 0 ? 'no_data' : sampleSize < 5 ? 'insufficient_data' : 'ok';
  return {
    status,
    value: status === 'ok' ? value : null,
    unit,
    sampleSize,
    sampleOf,
    attribution: 'deployment_time',
    trend: [
      bucketOf({
        value: sampleSize === 0 ? null : value,
        sampleSize,
        // The buckets of deployment frequency are never low-sample.
        lowSample: unit !== 'per_week' && sampleSize < 5,
      }),
    ],
  };
};

/** A window with deployments, changes, and resolved incidents. */
const withDeployments = (): Delivery => ({
  changeLeadTime: metricOf('hours', 'changes', 9, 18.46),
  deploymentFrequency: metricOf('per_week', 'deployments', 12, 2.8),
  failedDeploymentRecoveryTime: metricOf('hours', 'incidents', 6, 3),
  changeFailRate: metricOf('ratio', 'deployments', 12, 0.25),
  deploymentReworkRate: metricOf('ratio', 'deployments', 11, 0.125),
});

/** A window without deployments: every metric has a sample of 0. */
const withoutDeployments = (): Delivery => ({
  changeLeadTime: metricOf('hours', 'changes', 0, 0),
  deploymentFrequency: metricOf('per_week', 'deployments', 0, 0),
  failedDeploymentRecoveryTime: metricOf('hours', 'incidents', 0, 0),
  changeFailRate: metricOf('ratio', 'deployments', 0, 0),
  deploymentReworkRate: metricOf('ratio', 'deployments', 0, 0),
});

describe('deliveryNoDataText', () => {
  it('names the missing deployments for all five metrics when the window has none', () => {
    const delivery = withoutDeployments();

    for (const name of Object.keys(delivery) as (keyof Delivery)[]) {
      expect(deliveryNoDataText(delivery, name)).toBe(
        'no deployments in this period',
      );
    }
  });

  it('names what each metric is missing when the window has deployments', () => {
    const delivery = withDeployments();

    expect(deliveryNoDataText(delivery, 'changeLeadTime')).toBe(
      'no changes deployed in this period',
    );
    expect(deliveryNoDataText(delivery, 'failedDeploymentRecoveryTime')).toBe(
      'no resolved incidents in this period',
    );
    expect(deliveryNoDataText(delivery, 'deploymentReworkRate')).toBe(
      'no deployments with complete deployment data in this period',
    );
  });
});

describe('DeliverySectionComponent', () => {
  let fixture: ComponentFixture<DeliverySectionComponent>;

  /** Renders the section and returns its element. */
  const render = (delivery: Delivery) => {
    fixture = TestBed.createComponent(DeliverySectionComponent);
    fixture.componentRef.setInput('delivery', delivery);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const card = (section: HTMLElement, name: keyof Delivery) => {
    const element = section.querySelector<HTMLElement>(
      `app-metric-card[data-metric="${name}"]`,
    );
    if (element === null) {
      throw new Error(`no card for ${name}`);
    }
    return element;
  };

  const text = (element: Element, selector: string) =>
    element.querySelector(selector)?.textContent?.trim();

  it('groups the five metrics as throughput and instability', () => {
    const section = render(withDeployments());

    const groups = [
      ...section.querySelectorAll<HTMLElement>('.delivery-section__group'),
    ].map((group) => ({
      title: text(group, 'h2'),
      metrics: [...group.querySelectorAll('app-metric-card h3')].map((name) =>
        name.textContent?.trim(),
      ),
    }));
    expect(groups).toEqual([
      {
        title: 'Delivery throughput',
        metrics: [
          'Change lead time',
          'Deployment frequency',
          'Failed deployment recovery time',
        ],
      },
      {
        title: 'Delivery instability',
        metrics: ['Change fail rate', 'Deployment rework rate'],
      },
    ]);
  });

  it('names each group by its heading for assistive technology', () => {
    const section = render(withDeployments());

    for (const group of section.querySelectorAll('.delivery-section__group')) {
      const heading = section.querySelector(
        `#${group.getAttribute('aria-labelledby')}`,
      );
      expect(heading?.tagName).toBe('H2');
      expect(group.contains(heading)).toBe(true);
    }
  });

  it('shows each value with its sample size, a trend chart, and a definition panel', () => {
    const section = render(withDeployments());

    const leadTime = card(section, 'changeLeadTime');
    expect(text(leadTime, '.metric-card__value')).toBe('18.5 h');
    expect(text(leadTime, '.metric-card__sample')).toBe(
      'Sample size: 9 changes',
    );
    expect(
      leadTime.querySelector('app-trend-chart svg')?.getAttribute('aria-label'),
    ).toBe('Change lead time trend. The data is in the table below the chart.');
    expect(text(leadTime, '.definition-panel__toggle')).toBe('Definition');
    expect(text(card(section, 'changeFailRate'), '.metric-card__value')).toBe(
      '25%',
    );
    expect(section.querySelectorAll('app-trend-chart')).toHaveLength(5);
    expect(section.querySelectorAll('app-definition-panel')).toHaveLength(5);
  });

  it('formats a bucket of deployment frequency as a count of deployments', () => {
    const delivery = withDeployments();
    delivery.deploymentFrequency = {
      ...delivery.deploymentFrequency,
      trend: [bucketOf({ value: 3, sampleSize: 3, lowSample: false })],
    };
    const section = render(delivery);

    expect(
      text(
        card(section, 'deploymentFrequency'),
        '.trend-chart__table tbody td',
      ),
    ).toBe('3 deployments');
    expect(
      text(card(section, 'changeLeadTime'), '.trend-chart__table tbody td'),
    ).toBe('18.5 h');
  });

  it('shows no trend chart for a metric without trend buckets', () => {
    const delivery = withDeployments();
    delivery.changeFailRate = { ...delivery.changeFailRate, trend: [] };
    delivery.deploymentReworkRate = {
      ...delivery.deploymentReworkRate,
      trend: null,
    };
    const section = render(delivery);

    expect(
      card(section, 'changeFailRate').querySelector('app-trend-chart'),
    ).toBeNull();
    expect(
      card(section, 'deploymentReworkRate').querySelector('app-trend-chart'),
    ).toBeNull();
    expect(section.querySelectorAll('app-trend-chart')).toHaveLength(3);
  });

  it('shows "no deployments in this period" on all five cards when the window has no deployments', () => {
    const section = render(withoutDeployments());

    const statuses = [...section.querySelectorAll('app-metric-card')].map(
      (element) => text(element, '.metric-card__status'),
    );
    expect(statuses).toEqual(Array(5).fill('no deployments in this period'));
    expect(section.querySelector('.metric-card__value')).toBeNull();
  });

  it('shows "no resolved incidents in this period" only on recovery time when the window has deployments but no resolved incidents', () => {
    const delivery = withDeployments();
    delivery.failedDeploymentRecoveryTime = metricOf(
      'hours',
      'incidents',
      0,
      0,
    );
    const section = render(delivery);

    const recovery = card(section, 'failedDeploymentRecoveryTime');
    expect(text(recovery, '.metric-card__status')).toBe(
      'no resolved incidents in this period',
    );
    expect(text(recovery, '.metric-card__sample')).toBe(
      'Sample size: 0 incidents',
    );
    expect(recovery.querySelector('.metric-card__value')).toBeNull();
    for (const name of [
      'changeLeadTime',
      'deploymentFrequency',
      'changeFailRate',
      'deploymentReworkRate',
    ] as const) {
      expect(
        card(section, name).querySelector('.metric-card__status'),
      ).toBeNull();
      expect(
        card(section, name).querySelector('.metric-card__value'),
      ).not.toBeNull();
    }
  });

  it('shows the text of the missing data on each metric that has none when the window has deployments', () => {
    const delivery = withDeployments();
    delivery.changeLeadTime = metricOf('hours', 'changes', 0, 0);
    delivery.deploymentReworkRate = metricOf('ratio', 'deployments', 0, 0);
    const section = render(delivery);

    expect(text(card(section, 'changeLeadTime'), '.metric-card__status')).toBe(
      'no changes deployed in this period',
    );
    expect(
      text(card(section, 'deploymentReworkRate'), '.metric-card__status'),
    ).toBe('no deployments with complete deployment data in this period');
  });
});
