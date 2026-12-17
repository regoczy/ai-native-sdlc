import { TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  traceabilitySchema,
  type Metric,
  type Traceability,
} from '@ai-native-sdlc/contracts';
import {
  scenarioCoverageNoDataText,
  snapshotDetails,
  TraceabilitySectionComponent,
} from './traceability-section.component';

/** The status and value that a sample size gives. */
const headline = (sampleSize: number, value: number) => {
  const status: Metric['status'] =
    sampleSize === 0 ? 'no_data' : sampleSize < 5 ? 'insufficient_data' : 'ok';
  return { status, value: status === 'ok' ? value : null, sampleSize };
};

/** The spec reference share with one trend bucket of the same value. */
const specReferenceShareOf = (
  sampleSize: number,
  value: number,
): Traceability['specReferenceShare'] => ({
  ...headline(sampleSize, value),
  unit: 'ratio',
  sampleOf: 'changes',
  attribution: 'merge_time',
  trend: [
    {
      from: '2026-12-01',
      to: '2026-12-01',
      value: sampleSize === 0 ? null : value,
      sampleSize,
      lowSample: sampleSize < 5,
      partial: false,
    },
  ],
});

/** The snapshot of a traceability report. */
const snapshot = {
  commitSha: '0123456789abcdef0123456789abcdef01234567',
  generatedAt: '2026-12-16T09:05:30Z',
};

/** Scenario coverage of a snapshot, or before the first report. */
const scenarioCoverageOf = (
  sampleSize: number,
  value: number,
  uncoveredScenarioIds: string[],
  withSnapshot = true,
): Traceability['scenarioCoverage'] => ({
  ...headline(sampleSize, value),
  unit: 'ratio',
  sampleOf: 'scenarios',
  attribution: 'snapshot',
  trend: null,
  snapshot: withSnapshot ? snapshot : null,
  uncoveredScenarioIds,
});

/** A window with changes and a snapshot with two uncovered scenarios. */
const withData = (): Traceability => ({
  specReferenceShare: specReferenceShareOf(8, 0.875),
  scenarioCoverage: scenarioCoverageOf(20, 0.9, ['001/US1-AS2', '001/US2-AS4']),
});

/** A window without changes, before the first traceability report. */
const withoutData = (): Traceability => ({
  specReferenceShare: specReferenceShareOf(0, 0),
  scenarioCoverage: scenarioCoverageOf(0, 0, [], false),
});

describe('the fixtures of the traceability section', () => {
  it('pass the schema of the dashboard response', () => {
    expect(traceabilitySchema.safeParse(withData()).success).toBe(true);
    expect(traceabilitySchema.safeParse(withoutData()).success).toBe(true);
  });
});

describe('scenarioCoverageNoDataText', () => {
  it('tells the state before the first report from a report without scenarios', () => {
    expect(
      scenarioCoverageNoDataText(scenarioCoverageOf(0, 0, [], false)),
    ).toBe('no traceability report read yet');
    expect(scenarioCoverageNoDataText(scenarioCoverageOf(0, 0, []))).toBe(
      'no acceptance scenarios in the traceability report',
    );
  });
});

describe('snapshotDetails', () => {
  it('gives the short commit, the creation time in UTC, and the uncovered scenario IDs', () => {
    expect(
      snapshotDetails(
        scenarioCoverageOf(20, 0.9, ['001/US1-AS2', '001/US2-AS4']),
      ),
    ).toEqual([
      { id: 'commit', label: 'Commit', value: '0123456' },
      {
        id: 'generatedAt',
        label: 'Report created',
        value: 'Dec 16, 2026, 09:05 UTC',
      },
      {
        id: 'uncovered',
        label: 'Uncovered scenarios',
        value: '001/US1-AS2, 001/US2-AS4',
      },
    ]);
  });

  it('keeps the order of the response for the uncovered scenario IDs', () => {
    const [, , uncovered] = snapshotDetails(
      scenarioCoverageOf(20, 0.9, ['001/US2-AS4', '001/US1-AS2']),
    );
    expect(uncovered?.value).toBe('001/US2-AS4, 001/US1-AS2');
  });

  it('says "none" when every scenario is covered', () => {
    const [, , uncovered] = snapshotDetails(scenarioCoverageOf(20, 1, []));
    expect(uncovered?.value).toBe('none');
  });

  it('shows the creation time in UTC, not in the local time zone', () => {
    const [, generatedAt] = snapshotDetails({
      ...scenarioCoverageOf(20, 1, []),
      snapshot: { ...snapshot, generatedAt: '2026-12-16T23:30:00Z' },
    });
    expect(generatedAt?.value).toBe('Dec 16, 2026, 23:30 UTC');
  });

  it('gives nothing before the first report', () => {
    expect(snapshotDetails(scenarioCoverageOf(0, 0, [], false))).toEqual([]);
  });
});

describe('TraceabilitySectionComponent', () => {
  let fixture: ComponentFixture<TraceabilitySectionComponent>;

  /** Renders the section and returns its element. */
  const render = (traceability: Traceability) => {
    fixture = TestBed.createComponent(TraceabilitySectionComponent);
    fixture.componentRef.setInput('traceability', traceability);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const card = (section: HTMLElement, name: keyof Traceability) => {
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

  /** The details of a card as label and value pairs. */
  const details = (element: Element) =>
    [...element.querySelectorAll('.metric-card__detail')].map((detail) => [
      text(detail, 'dt'),
      text(detail, 'dd'),
    ]);

  it('shows the two metrics under one heading, both project-specific', () => {
    const section = render(withData());

    const region = section.querySelector('section');
    const heading = section.querySelector(
      `#${region?.getAttribute('aria-labelledby')}`,
    );
    expect(heading?.tagName).toBe('H2');
    expect(heading?.textContent?.trim()).toBe('Traceability');
    expect(
      [...section.querySelectorAll('app-metric-card h3')].map((name) =>
        name.textContent?.trim(),
      ),
    ).toEqual(['Spec reference share', 'Scenario coverage']);
    expect(
      [...section.querySelectorAll('.metric-card__origin')].map((origin) =>
        origin.textContent?.trim(),
      ),
    ).toEqual(['Project-specific', 'Project-specific']);
    expect(section.querySelectorAll('app-definition-panel')).toHaveLength(2);
  });

  it('shows the spec reference share with its sample and trend chart', () => {
    const share = card(render(withData()), 'specReferenceShare');

    expect(text(share, '.metric-card__value')).toBe('87.5%');
    expect(text(share, '.metric-card__sample')).toBe('Sample size: 8 changes');
    expect(
      share.querySelector('app-trend-chart svg')?.getAttribute('aria-label'),
    ).toBe(
      'Spec reference share trend. The data is in the table below the chart.',
    );
    expect(text(share, '.trend-chart__table tbody td')).toBe('87.5%');
  });

  it('shows scenario coverage with the commit and time of its snapshot, and no trend', () => {
    const coverage = card(render(withData()), 'scenarioCoverage');

    expect(text(coverage, '.metric-card__value')).toBe('90%');
    expect(text(coverage, '.metric-card__sample')).toBe(
      'Sample size: 20 scenarios',
    );
    expect(coverage.querySelector('app-trend-chart')).toBeNull();
    expect(text(coverage, '.traceability-section__snapshot-note')).toBe(
      'Snapshot of main, not limited to the selected period.',
    );
    expect(details(coverage)).toEqual([
      ['Commit', '0123456'],
      ['Report created', 'Dec 16, 2026, 09:05 UTC'],
      ['Uncovered scenarios', '001/US1-AS2, 001/US2-AS4'],
    ]);
  });

  it('shows the uncovered scenario IDs as plain text, not as links', () => {
    const coverage = card(render(withData()), 'scenarioCoverage');

    const uncovered = coverage.querySelector('[data-detail="uncovered"] dd');
    expect(uncovered?.children).toHaveLength(0);
    expect(coverage.querySelector('a')).toBeNull();
  });

  it('keeps the snapshot of scenario coverage with insufficient data, without a value', () => {
    const traceability = withData();
    traceability.scenarioCoverage = scenarioCoverageOf(3, 0.5, ['001/US1-AS1']);
    const coverage = card(render(traceability), 'scenarioCoverage');

    expect(text(coverage, '.metric-card__status')).toBe('insufficient data');
    expect(coverage.querySelector('.metric-card__value')).toBeNull();
    expect(details(coverage)).toEqual([
      ['Commit', '0123456'],
      ['Report created', 'Dec 16, 2026, 09:05 UTC'],
      ['Uncovered scenarios', '001/US1-AS1'],
    ]);
  });

  it('names what each metric is missing before the first report and without changes', () => {
    const section = render(withoutData());

    expect(
      text(card(section, 'specReferenceShare'), '.metric-card__status'),
    ).toBe('no changes merged in this period');
    const coverage = card(section, 'scenarioCoverage');
    expect(text(coverage, '.metric-card__status')).toBe(
      'no traceability report read yet',
    );
    expect(details(coverage)).toEqual([]);
    expect(text(coverage, '.traceability-section__snapshot-note')).toBe(
      'Snapshot of main, not limited to the selected period.',
    );
    expect(section.querySelector('.metric-card__value')).toBeNull();
  });

  it('names a report without scenarios and still shows its snapshot', () => {
    const traceability = withData();
    traceability.scenarioCoverage = scenarioCoverageOf(0, 0, []);
    const coverage = card(render(traceability), 'scenarioCoverage');

    expect(text(coverage, '.metric-card__status')).toBe(
      'no acceptance scenarios in the traceability report',
    );
    expect(details(coverage)).toEqual([
      ['Commit', '0123456'],
      ['Report created', 'Dec 16, 2026, 09:05 UTC'],
      ['Uncovered scenarios', 'none'],
    ]);
  });

  it('shows no trend chart for the spec reference share without trend buckets', () => {
    const traceability = withData();
    traceability.specReferenceShare = {
      ...traceability.specReferenceShare,
      trend: [],
    };
    const section = render(traceability);

    expect(section.querySelector('app-trend-chart')).toBeNull();
  });
});
