import { TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  comparisonSectionSchema,
  type Comparison,
  type ComparisonSection,
} from '@ai-native-sdlc/contracts';
import {
  ComparisonSectionComponent,
  comparisonView,
} from './comparison-section.component';

/** The correlation note of the fixtures. */
const note =
  'This comparison shows correlation, not cause. AI-assisted and other changes can differ in size, kind, and author, so a difference between the groups does not show that AI assistance caused it.';

/** An available comparison with the value and sample size of each group. */
const available = (
  aiAssisted: [value: number, sampleSize: number],
  other: [value: number, sampleSize: number],
): Comparison => ({
  status: 'available',
  aiAssisted: { value: aiAssisted[0], sampleSize: aiAssisted[1] },
  other: { value: other[0], sampleSize: other[1] },
});

/** A comparison without a comparison group, with its reason. */
const noComparisonGroup = (
  reason: string,
  aiAssisted: number,
  other: number,
): Comparison => ({
  status: 'no_comparison_group',
  reason,
  sampleSizes: { aiAssisted, other },
});

/** The reason of the change lead time fixture without a comparison group. */
const leadTimeReason =
  'Fewer than 5 changes in the group of other changes count for change lead time in this period. A comparison needs at least 5 changes in each group.';

/** The reason of the follow-up fix rate fixture without a comparison group. */
const fixRateReason =
  'Fewer than 5 changes in the group of other changes count for follow-up fix rate in this period. A comparison needs at least 5 changes in each group.';

/** Both metrics compared, as in a repository with mixed AI use. */
const bothCompared = (): ComparisonSection => ({
  changeLeadTime: available([18.5, 12], [37, 6]),
  followUpFixRate: available([0.25, 8], [0.1, 10]),
  note,
});

/** Neither metric compared, as in a repository of AI-assisted changes. */
const neitherCompared = (): ComparisonSection => ({
  changeLeadTime: noComparisonGroup(leadTimeReason, 14, 1),
  followUpFixRate: noComparisonGroup(fixRateReason, 9, 0),
  note,
});

/** Change lead time compared, the follow-up fix rate not. */
const onlyLeadTimeCompared = (): ComparisonSection => ({
  changeLeadTime: available([18.5, 12], [37, 6]),
  followUpFixRate: noComparisonGroup(fixRateReason, 9, 4),
  note,
});

describe('the fixtures of the comparison section', () => {
  it('pass the schema of the dashboard response', () => {
    for (const fixture of [
      bothCompared(),
      neitherCompared(),
      onlyLeadTimeCompared(),
    ]) {
      expect(comparisonSectionSchema.safeParse(fixture).success).toBe(true);
    }
  });
});

describe('comparisonView', () => {
  it('gives one bar per group, AI-assisted first, with value and sample size', () => {
    expect(
      comparisonView('changeLeadTime', available([18.5, 12], [37, 6])),
    ).toEqual({
      status: 'available',
      bars: [
        {
          group: 'aiAssisted',
          label: 'AI-assisted',
          value: '18.5 h',
          sampleSize: '12 changes',
          width: 50,
        },
        {
          group: 'other',
          label: 'Other changes',
          value: '37 h',
          sampleSize: '6 changes',
          width: 100,
        },
      ],
    });
  });

  it('scales change lead time to the larger of the two values', () => {
    const view = comparisonView('changeLeadTime', available([40, 5], [10, 5]));
    expect(
      view.status === 'available' && view.bars.map((bar) => bar.width),
    ).toEqual([100, 25]);
  });

  it('scales the follow-up fix rate to 100%', () => {
    const view = comparisonView(
      'followUpFixRate',
      available([0.25, 8], [0.1, 10]),
    );
    expect(
      view.status === 'available' &&
        view.bars.map((bar) => [bar.value, bar.width]),
    ).toEqual([
      ['25%', 25],
      ['10%', 10],
    ]);
  });

  it('draws empty bars when both groups have the value zero', () => {
    const view = comparisonView('changeLeadTime', available([0, 5], [0, 5]));
    expect(
      view.status === 'available' && view.bars.map((bar) => bar.width),
    ).toEqual([0, 0]);
  });

  it('gives the reason and both sample sizes, and no bars, without a comparison group', () => {
    expect(
      comparisonView('followUpFixRate', noComparisonGroup(fixRateReason, 1, 0)),
    ).toEqual({
      status: 'no_comparison_group',
      reason: fixRateReason,
      samples: [
        { group: 'aiAssisted', label: 'AI-assisted', sampleSize: '1 change' },
        { group: 'other', label: 'Other changes', sampleSize: '0 changes' },
      ],
    });
  });
});

describe('ComparisonSectionComponent', () => {
  let fixture: ComponentFixture<ComparisonSectionComponent>;

  /** Renders the section and returns its element. */
  const render = (comparison: ComparisonSection) => {
    fixture = TestBed.createComponent(ComparisonSectionComponent);
    fixture.componentRef.setInput('comparison', comparison);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const metric = (
    section: HTMLElement,
    name: 'changeLeadTime' | 'followUpFixRate',
  ) => {
    const element = section.querySelector<HTMLElement>(
      `article[data-metric="${name}"]`,
    );
    if (element === null) {
      throw new Error(`no comparison for ${name}`);
    }
    return element;
  };

  const text = (element: Element, selector: string) =>
    element.querySelector(selector)?.textContent?.trim();

  /** The groups of a comparison chart as label, value, sample size, and bar width. */
  const chart = (element: Element) =>
    [...element.querySelectorAll('.comparison-section__group')].map((group) => [
      text(group, 'dt'),
      text(group, '.comparison-section__value'),
      text(group, '.comparison-section__sample'),
      group.querySelector<HTMLElement>('.comparison-section__bar')?.style.width,
    ]);

  /** The sample sizes shown without a comparison group, as label and value. */
  const samples = (element: Element) =>
    [...element.querySelectorAll('.metric-card__detail')].map((detail) => [
      text(detail, 'dt'),
      text(detail, 'dd'),
    ]);

  it('shows the two metrics side by side under one heading', () => {
    const section = render(bothCompared());

    const region = section.querySelector('section');
    const heading = section.querySelector(
      `#${region?.getAttribute('aria-labelledby')}`,
    );
    expect(heading?.tagName).toBe('H2');
    expect(heading?.textContent?.trim()).toBe('AI-assisted and other changes');
    expect(
      [...section.querySelectorAll('article h3')].map((name) =>
        name.textContent?.trim(),
      ),
    ).toEqual(['Change lead time', 'Follow-up fix rate']);
  });

  it('shows both groups side by side with their sample sizes and the correlation note', () => {
    const section = render(bothCompared());

    expect(chart(metric(section, 'changeLeadTime'))).toEqual([
      ['AI-assisted', '18.5 h', '12 changes', '50%'],
      ['Other changes', '37 h', '6 changes', '100%'],
    ]);
    expect(chart(metric(section, 'followUpFixRate'))).toEqual([
      ['AI-assisted', '25%', '8 changes', '25%'],
      ['Other changes', '10%', '10 changes', '10%'],
    ]);
    expect(section.textContent).not.toContain('no comparison group available');
    expect(text(section, '.comparison-section__note')).toBe(note);
  });

  it('hides the bars from assistive technology, because the text repeats them', () => {
    const tracks = render(bothCompared()).querySelectorAll(
      '.comparison-section__track',
    );

    expect(tracks).toHaveLength(4);
    for (const track of tracks) {
      expect(track.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('shows "no comparison group available" with the reason and no chart', () => {
    const section = render(neitherCompared());

    const leadTime = metric(section, 'changeLeadTime');
    expect(text(leadTime, '.comparison-section__status')).toBe(
      'no comparison group available',
    );
    expect(text(leadTime, '.comparison-section__reason')).toBe(leadTimeReason);
    expect(samples(leadTime)).toEqual([
      ['AI-assisted', '14 changes'],
      ['Other changes', '1 change'],
    ]);
    const fixRate = metric(section, 'followUpFixRate');
    expect(text(fixRate, '.comparison-section__status')).toBe(
      'no comparison group available',
    );
    expect(text(fixRate, '.comparison-section__reason')).toBe(fixRateReason);
    expect(section.querySelector('.comparison-section__chart')).toBeNull();
    expect(section.querySelector('.comparison-section__bar')).toBeNull();
    expect(text(section, '.comparison-section__note')).toBe(note);
  });

  it('compares one metric and shows "no comparison group available" for the other', () => {
    const section = render(onlyLeadTimeCompared());

    const leadTime = metric(section, 'changeLeadTime');
    expect(chart(leadTime)).toEqual([
      ['AI-assisted', '18.5 h', '12 changes', '50%'],
      ['Other changes', '37 h', '6 changes', '100%'],
    ]);
    expect(leadTime.querySelector('.comparison-section__status')).toBeNull();

    const fixRate = metric(section, 'followUpFixRate');
    expect(text(fixRate, '.comparison-section__status')).toBe(
      'no comparison group available',
    );
    expect(text(fixRate, '.comparison-section__reason')).toBe(fixRateReason);
    expect(samples(fixRate)).toEqual([
      ['AI-assisted', '9 changes'],
      ['Other changes', '4 changes'],
    ]);
    expect(fixRate.querySelector('.comparison-section__chart')).toBeNull();
    expect(text(section, '.comparison-section__note')).toBe(note);
  });
});
