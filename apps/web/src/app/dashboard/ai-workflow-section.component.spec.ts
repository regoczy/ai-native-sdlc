import { TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  aiWorkflowSchema,
  type AiWorkflow,
  type Metric,
  type TrendBucket,
} from '@ai-native-sdlc/contracts';
import {
  aiWorkflowDetails,
  AiWorkflowSectionComponent,
} from './ai-workflow-section.component';

/** A trend bucket of one day. */
const bucketOf = (value: number | null, sampleSize: number): TrendBucket => ({
  from: '2026-12-01',
  to: '2026-12-01',
  value,
  sampleSize,
  lowSample: sampleSize < 5,
  partial: false,
});

/**
 * The fields that every AI workflow metric shares, with the status that the
 * sample size gives and one trend bucket with the same value and sample.
 */
const metricOf = <Unit extends 'ratio' | 'per_change'>(
  unit: Unit,
  sampleSize: number,
  value: number,
) => {
  const status: Metric['status'] =
    sampleSize === 0 ? 'no_data' : sampleSize < 5 ? 'insufficient_data' : 'ok';
  return {
    status,
    value: status === 'ok' ? value : null,
    unit,
    sampleSize,
    sampleOf: 'changes' as const,
    attribution: 'merge_time' as const,
    trend: [bucketOf(sampleSize === 0 ? null : value, sampleSize)],
  };
};

/** A window in which every metric reaches the minimum sample size. */
const withData = (): AiWorkflow => ({
  aiAssistedShare: { ...metricOf('ratio', 12, 0.75), count: 9 },
  aiReviewFindings: {
    ...metricOf('per_change', 8, 1.75),
    bySeverity: { high: 2, medium: 5, low: 4, unspecified: 3 },
  },
  reviewFixRounds: { ...metricOf('per_change', 10, 1.6), max: 4 },
  aiReviewEscapeRate: { ...metricOf('ratio', 10, 0.2), findingCount: 3 },
  followUpFixRate: {
    ...metricOf('ratio', 6, 0.5),
    attribution: 'observation_end',
    underObservation: { count: 7, alreadyFixed: 2 },
  },
});

/** A window without changes: every metric has a sample of 0. */
const withoutData = (): AiWorkflow => ({
  aiAssistedShare: { ...metricOf('ratio', 0, 0), count: 0 },
  aiReviewFindings: {
    ...metricOf('per_change', 0, 0),
    bySeverity: { high: 0, medium: 0, low: 0, unspecified: 0 },
  },
  reviewFixRounds: { ...metricOf('per_change', 0, 0), max: null },
  aiReviewEscapeRate: { ...metricOf('ratio', 0, 0), findingCount: 0 },
  followUpFixRate: {
    ...metricOf('ratio', 0, 0),
    attribution: 'observation_end',
    underObservation: { count: 0, alreadyFixed: 0 },
  },
});

describe('the fixtures of the AI workflow section', () => {
  it('pass the schema of the dashboard response', () => {
    expect(aiWorkflowSchema.safeParse(withData()).success).toBe(true);
    expect(aiWorkflowSchema.safeParse(withoutData()).success).toBe(true);
  });
});

describe('aiWorkflowDetails', () => {
  it('lists the findings by severity, with the findings that have none', () => {
    expect(aiWorkflowDetails(withData(), 'aiReviewFindings')).toEqual([
      { id: 'high', label: 'High severity', value: '2' },
      { id: 'medium', label: 'Medium severity', value: '5' },
      { id: 'low', label: 'Low severity', value: '4' },
      { id: 'unspecified', label: 'No severity given', value: '3' },
    ]);
  });

  it('gives the maximum of the review–fix rounds, and nothing while it is null', () => {
    expect(aiWorkflowDetails(withData(), 'reviewFixRounds')).toEqual([
      { id: 'max', label: 'Maximum rounds', value: '4' },
    ]);
    expect(aiWorkflowDetails(withoutData(), 'reviewFixRounds')).toEqual([]);
  });

  it('gives the number of escaped findings', () => {
    expect(aiWorkflowDetails(withData(), 'aiReviewEscapeRate')).toEqual([
      { id: 'findingCount', label: 'Escaped findings', value: '3' },
    ]);
  });

  it('gives the changes under observation and how many already have a fix', () => {
    expect(aiWorkflowDetails(withData(), 'followUpFixRate')).toEqual([
      {
        id: 'underObservation',
        label: 'Changes under observation',
        value: '7',
      },
      {
        id: 'alreadyFixed',
        label: 'Of them, already with a fix',
        value: '2',
      },
    ]);
  });

  it('gives the count of AI-assisted changes', () => {
    expect(aiWorkflowDetails(withData(), 'aiAssistedShare')).toEqual([
      { id: 'count', label: 'AI-assisted changes', value: '9' },
    ]);
  });
});

describe('AiWorkflowSectionComponent', () => {
  let fixture: ComponentFixture<AiWorkflowSectionComponent>;

  /** Renders the section and returns its element. */
  const render = (aiWorkflow: AiWorkflow) => {
    fixture = TestBed.createComponent(AiWorkflowSectionComponent);
    fixture.componentRef.setInput('aiWorkflow', aiWorkflow);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const card = (section: HTMLElement, name: keyof AiWorkflow) => {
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

  it('shows the five metrics under one heading, the AI-assisted share last', () => {
    const section = render(withData());

    const region = section.querySelector('section');
    const heading = section.querySelector(
      `#${region?.getAttribute('aria-labelledby')}`,
    );
    expect(heading?.tagName).toBe('H2');
    expect(heading?.textContent?.trim()).toBe('AI workflow');
    expect(
      [...section.querySelectorAll('app-metric-card h3')].map((name) =>
        name.textContent?.trim(),
      ),
    ).toEqual([
      'AI review findings per change',
      'Review–fix rounds',
      'AI review escape rate',
      'Follow-up fix rate',
      'AI-assisted share',
    ]);
  });

  it('labels every metric as project-specific', () => {
    const section = render(withData());

    expect(
      [...section.querySelectorAll('.metric-card__origin')].map((origin) =>
        origin.textContent?.trim(),
      ),
    ).toEqual(Array(5).fill('Project-specific'));
  });

  it('shows each metric with a trend chart and a definition panel', () => {
    const section = render(withData());

    expect(section.querySelectorAll('app-trend-chart')).toHaveLength(5);
    expect(section.querySelectorAll('app-definition-panel')).toHaveLength(5);
    const rounds = card(section, 'reviewFixRounds');
    expect(
      rounds.querySelector('app-trend-chart svg')?.getAttribute('aria-label'),
    ).toBe(
      'Review–fix rounds trend. The data is in the table below the chart.',
    );
    expect(text(rounds, '.trend-chart__table tbody td')).toBe('1.6 per change');
    expect(
      text(card(section, 'aiReviewEscapeRate'), '.trend-chart__table tbody td'),
    ).toBe('20%');
  });

  it('shows the AI review findings per change with the severity distribution', () => {
    const findings = card(render(withData()), 'aiReviewFindings');

    expect(text(findings, '.metric-card__value')).toBe('1.8 per change');
    expect(text(findings, '.metric-card__sample')).toBe(
      'Sample size: 8 changes',
    );
    expect(details(findings)).toEqual([
      ['High severity', '2'],
      ['Medium severity', '5'],
      ['Low severity', '4'],
      ['No severity given', '3'],
    ]);
  });

  it('shows the mean of the review–fix rounds with the maximum', () => {
    const rounds = card(render(withData()), 'reviewFixRounds');

    expect(text(rounds, '.metric-card__value')).toBe('1.6 per change');
    expect(details(rounds)).toEqual([['Maximum rounds', '4']]);
  });

  it('shows the escape rate with the number of escaped findings', () => {
    const escapeRate = card(render(withData()), 'aiReviewEscapeRate');

    expect(text(escapeRate, '.metric-card__value')).toBe('20%');
    expect(details(escapeRate)).toEqual([['Escaped findings', '3']]);
  });

  it('shows the follow-up fix rate with the changes under observation', () => {
    const fixRate = card(render(withData()), 'followUpFixRate');

    expect(text(fixRate, '.metric-card__value')).toBe('50%');
    expect(text(fixRate, '.metric-card__sample')).toBe(
      'Sample size: 6 changes',
    );
    expect(details(fixRate)).toEqual([
      ['Changes under observation', '7'],
      ['Of them, already with a fix', '2'],
    ]);
  });

  it('shows the AI-assisted share with its count, marked as context', () => {
    const section = render(withData());
    const share = card(section, 'aiAssistedShare');

    expect(text(share, '.metric-card__value')).toBe('75%');
    expect(details(share)).toEqual([['AI-assisted changes', '9']]);
    expect(text(share, '.ai-workflow-section__context')).toBe(
      'Context for the other metrics.',
    );
    expect(
      section.querySelectorAll('.ai-workflow-section__context'),
    ).toHaveLength(1);
  });

  it('keeps the counts of a metric with insufficient data, without a value', () => {
    const aiWorkflow = withData();
    aiWorkflow.followUpFixRate = {
      ...metricOf('ratio', 3, 0.5),
      attribution: 'observation_end',
      underObservation: { count: 7, alreadyFixed: 2 },
    };
    const fixRate = card(render(aiWorkflow), 'followUpFixRate');

    expect(text(fixRate, '.metric-card__status')).toBe('insufficient data');
    expect(fixRate.querySelector('.metric-card__value')).toBeNull();
    expect(details(fixRate)).toEqual([
      ['Changes under observation', '7'],
      ['Of them, already with a fix', '2'],
    ]);
  });

  it('names what each metric is missing when it has no data', () => {
    const section = render(withoutData());

    const status = (name: keyof AiWorkflow) =>
      text(card(section, name), '.metric-card__status');
    expect(status('aiAssistedShare')).toBe('no changes merged in this period');
    expect(status('aiReviewFindings')).toBe(
      'no reviewed changes with complete AI review data in this period',
    );
    expect(status('reviewFixRounds')).toBe(
      'no reviewed changes in this period',
    );
    expect(status('aiReviewEscapeRate')).toBe(
      'no reviewed changes in this period',
    );
    expect(status('followUpFixRate')).toBe(
      'no changes whose observation period ended in this period',
    );
    expect(section.querySelector('.metric-card__value')).toBeNull();
    expect(details(card(section, 'reviewFixRounds'))).toEqual([]);
  });

  it('shows the text of the missing data only on the metric that has none', () => {
    const aiWorkflow = withData();
    aiWorkflow.aiReviewFindings = withoutData().aiReviewFindings;
    const section = render(aiWorkflow);

    expect(
      text(card(section, 'aiReviewFindings'), '.metric-card__status'),
    ).toBe('no reviewed changes with complete AI review data in this period');
    expect(section.querySelectorAll('.metric-card__status')).toHaveLength(1);
    expect(section.querySelectorAll('.metric-card__value')).toHaveLength(4);
  });

  it('shows no trend chart for a metric without trend buckets', () => {
    const aiWorkflow = withData();
    aiWorkflow.aiAssistedShare = { ...aiWorkflow.aiAssistedShare, trend: [] };
    const section = render(aiWorkflow);

    expect(
      card(section, 'aiAssistedShare').querySelector('app-trend-chart'),
    ).toBeNull();
    expect(section.querySelectorAll('app-trend-chart')).toHaveLength(4);
  });
});
