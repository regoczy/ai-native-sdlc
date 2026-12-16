import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { TrendBucket } from '@ai-native-sdlc/contracts';
import {
  CHART_WIDTH,
  formatBucketPeriod,
  layoutTrend,
  TrendChartComponent,
} from './trend-chart.component';

/** A daily bucket with a value of 2 and a sample of 5. */
const bucketOf = (fields: Partial<TrendBucket> = {}): TrendBucket => ({
  from: '2026-12-01',
  to: '2026-12-01',
  value: 2,
  sampleSize: 5,
  lowSample: false,
  partial: false,
  ...fields,
});

describe('formatBucketPeriod', () => {
  it('shows the day of a daily bucket', () => {
    expect(formatBucketPeriod({ from: '2026-12-03', to: '2026-12-03' })).toBe(
      'Dec 3',
    );
  });

  it('shows the first and last day of a weekly bucket', () => {
    expect(formatBucketPeriod({ from: '2026-11-30', to: '2026-12-06' })).toBe(
      'Nov 30 – Dec 6',
    );
  });

  it('reads the dates in UTC', () => {
    expect(formatBucketPeriod({ from: '2026-01-01', to: '2026-01-01' })).toBe(
      'Jan 1',
    );
  });
});

describe('layoutTrend', () => {
  it('centres each bucket in an equal share of the width, oldest on the left', () => {
    const { points } = layoutTrend([
      bucketOf({ value: 1 }),
      bucketOf({ value: 2 }),
      bucketOf({ value: 3 }),
    ]);
    expect(points.map((point) => point?.x)).toEqual([
      CHART_WIDTH / 6,
      CHART_WIDTH / 2,
      (CHART_WIDTH * 5) / 6,
    ]);
  });

  it('scales the values from the zero line to the largest value', () => {
    const { points, baseline } = layoutTrend([
      bucketOf({ value: 0 }),
      bucketOf({ value: 5 }),
      bucketOf({ value: 10 }),
    ]);
    const [zero, half, top] = points.map((point) => point?.y ?? NaN);
    expect(zero).toBe(baseline);
    expect(top).toBeLessThan(half);
    expect(baseline - half).toBeCloseTo((baseline - top) / 2);
  });

  it('draws all values on the zero line when every value is zero', () => {
    const { points, baseline } = layoutTrend([
      bucketOf({ value: 0 }),
      bucketOf({ value: 0 }),
    ]);
    expect(points.map((point) => point?.y)).toEqual([baseline, baseline]);
  });

  it('leaves an empty bucket as a gap: no point and no line over it', () => {
    const { points, segments } = layoutTrend([
      bucketOf({ value: 1 }),
      bucketOf({ value: null, sampleSize: 0, lowSample: true }),
      bucketOf({ value: 3 }),
      bucketOf({ value: 4 }),
    ]);
    expect(points[1]).toBeNull();
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ x1: points[2]?.x, x2: points[3]?.x });
  });

  it('marks a low-sample point and every line that touches it', () => {
    const { points, segments } = layoutTrend([
      bucketOf(),
      bucketOf({ sampleSize: 2, lowSample: true }),
      bucketOf(),
      bucketOf(),
    ]);
    expect(points.map((point) => point?.lowSample)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(segments.map((segment) => segment.lowSample)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('puts a band behind every partial bucket', () => {
    const { partialBands } = layoutTrend([
      bucketOf({ partial: true }),
      bucketOf(),
      bucketOf(),
      bucketOf({ partial: true }),
    ]);
    expect(partialBands).toEqual([
      { x: 0, width: CHART_WIDTH / 4 },
      { x: (CHART_WIDTH * 3) / 4, width: CHART_WIDTH / 4 },
    ]);
  });

  it('lays out 30 daily buckets', () => {
    const buckets = Array.from({ length: 30 }, () => bucketOf());
    const { points, segments } = layoutTrend(buckets);
    expect(points).toHaveLength(30);
    expect(segments).toHaveLength(29);
  });

  it('draws nothing when every bucket is empty', () => {
    const { points, segments } = layoutTrend([
      bucketOf({ value: null, sampleSize: 0 }),
      bucketOf({ value: null, sampleSize: 0 }),
    ]);
    expect(points).toEqual([null, null]);
    expect(segments).toEqual([]);
  });
});

describe('TrendChartComponent', () => {
  let fixture: ComponentFixture<TrendChartComponent>;

  const render = (buckets: TrendBucket[]): HTMLElement => {
    fixture.componentRef.setInput('buckets', buckets);
    fixture.componentRef.setInput('label', 'Change lead time trend');
    fixture.componentRef.setInput(
      'formatValue',
      (value: number) => `${value} h`,
    );
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const tableRows = (element: HTMLElement): string[][] =>
    Array.from(element.querySelectorAll('tbody tr')).map((row) =>
      Array.from(row.children).map((cell) => cell.textContent?.trim() ?? ''),
    );

  beforeEach(() => {
    fixture = TestBed.createComponent(TrendChartComponent);
  });

  it('draws one series: a point per bucket with a value and lines between neighbours', () => {
    const element = render([
      bucketOf({ from: '2026-12-01', to: '2026-12-01', value: 1 }),
      bucketOf({ from: '2026-12-02', to: '2026-12-02', value: 2 }),
      bucketOf({ from: '2026-12-03', to: '2026-12-03', value: 3 }),
    ]);
    expect(element.querySelectorAll('.trend-chart__point')).toHaveLength(3);
    expect(element.querySelectorAll('.trend-chart__segment')).toHaveLength(2);
    expect(element.querySelector('svg')?.getAttribute('aria-label')).toContain(
      'Change lead time trend',
    );
  });

  it('draws a low-sample bucket de-emphasized and names the mark', () => {
    const element = render([
      bucketOf({ from: '2026-12-01', to: '2026-12-01' }),
      bucketOf({
        from: '2026-12-02',
        to: '2026-12-02',
        sampleSize: 2,
        lowSample: true,
      }),
    ]);
    expect(
      element.querySelectorAll('.trend-chart__point--low-sample'),
    ).toHaveLength(1);
    expect(
      element.querySelectorAll('.trend-chart__segment--low-sample'),
    ).toHaveLength(1);
    expect(
      element.querySelector('.trend-chart__legend')?.textContent,
    ).toContain('Hollow point: low sample.');
  });

  it('leaves an empty bucket as a gap and names it', () => {
    const element = render([
      bucketOf({ from: '2026-12-01', to: '2026-12-01' }),
      bucketOf({
        from: '2026-12-02',
        to: '2026-12-02',
        value: null,
        sampleSize: 0,
        lowSample: true,
      }),
      bucketOf({ from: '2026-12-03', to: '2026-12-03' }),
    ]);
    expect(element.querySelectorAll('.trend-chart__point')).toHaveLength(2);
    expect(element.querySelectorAll('.trend-chart__segment')).toHaveLength(0);
    expect(
      element.querySelector('.trend-chart__legend')?.textContent,
    ).toContain('Gap: no data.');
  });

  it('marks a partial bucket with a band and names it', () => {
    const element = render([
      bucketOf({ from: '2026-12-01', to: '2026-12-01' }),
      bucketOf({ from: '2026-12-02', to: '2026-12-02', partial: true }),
    ]);
    expect(element.querySelectorAll('.trend-chart__partial')).toHaveLength(1);
    expect(
      element.querySelector('.trend-chart__legend')?.textContent,
    ).toContain('Shaded: partial period.');
  });

  it('shows no legend when no bucket needs one', () => {
    const element = render([
      bucketOf({ from: '2026-12-01', to: '2026-12-01' }),
      bucketOf({ from: '2026-12-02', to: '2026-12-02' }),
    ]);
    expect(element.querySelector('.trend-chart__legend')).toBeNull();
  });

  it('offers the same data as a table, oldest first', () => {
    const element = render([
      bucketOf({
        from: '2026-11-30',
        to: '2026-12-06',
        value: 18.5,
        sampleSize: 7,
        partial: true,
      }),
      bucketOf({
        from: '2026-12-07',
        to: '2026-12-13',
        value: 4,
        sampleSize: 3,
        lowSample: true,
      }),
      bucketOf({
        from: '2026-12-14',
        to: '2026-12-20',
        value: null,
        sampleSize: 0,
        lowSample: true,
      }),
    ]);
    expect(element.querySelector('caption')?.textContent?.trim()).toBe(
      'Change lead time trend',
    );
    expect(tableRows(element)).toEqual([
      ['Nov 30 – Dec 6', '18.5 h', '7', 'partial period'],
      ['Dec 7 – Dec 13', '4 h', '3', 'low sample'],
      ['Dec 14 – Dec 20', 'no data', '0', ''],
    ]);
  });
});
